import { useMinimumLoading } from "../../hooks/use-minimum-loading";
import { useWarningAccess, useWarningCounts } from "../../hooks/use-warning-access";
import { WarningHistoryDialog } from "../../components/AccountWarnings";
import { AccountContactFields } from "../../components/AccountContactFields";
import { contactPayload, contactError } from "../../utils/account-contact";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useErrorStore } from "../../stores/error";
import {
  getUsers,
  editUser,
  getPositions,
  changeUserPassword,
  getDepartments,
  deactivateUser,
  activateUser,
} from "../../api/user";
import { useUserStore } from "../../stores/user";
import { useCanEditAnyUser, useCanViewCardActivity } from "../../hooks/use-permissions";
import Button from "../../components/Button";
import { ModalWrapper } from "../../components/modal";
import { MultiSelect } from "../../components/MultiSelect";
import type { Position } from "../../types/Position";
import { useNavigate } from "react-router";
import racoonLoading from "../../assets/images/racoon-loading.gif";
import { matchesUserSearch } from "../../utils/user-search";
import { formatDateTime } from "../../utils/date";

type Department = {
  id: number;
  name: string;
};

type User = {
  id: number;
  login: string;
  first_name: string;
  last_name: string;
  middle_name: string | null;
  department: string | null;
  departments?: Department[];
  course: string | null;
  group: string | null;
  birth_date: string | null;
  telegram: string | null;
  phone?: string | null;
  education_format?: "бюджет" | "платное" | null;
  position_id: number;
  position_name: string | null;
  is_active: boolean;
  is_deactivated: boolean;
  last_seen_at?: string | null;
};

type SortKey = "name" | "course" | "group" | "position" | "lastSeen";

function sortValueOf(user: User, key: SortKey): string {
  switch (key) {
    case "name":
      return `${user.last_name} ${user.first_name} ${user.middle_name || ""}`.trim();
    case "course":
      return user.course || "";
    case "group":
      return user.group || "";
    case "position":
      return user.position_name || "";
    case "lastSeen":
      // ISO 8601 strings sort lexicographically in chronological order —
      // no need for a Date() conversion just to compare them.
      return user.last_seen_at || "";
  }
}

function compareSortValues(a: string, b: string): number {
  const aNum = Number(a);
  const bNum = Number(b);
  if (a !== "" && b !== "" && !Number.isNaN(aNum) && !Number.isNaN(bNum)) {
    return aNum - bNum;
  }
  return a.localeCompare(b, "ru");
}

type UserFormData = {
  first_name: string;
  last_name: string;
  middle_name: string;
  department_ids: number[];
  course: string;
  group: string;
  birth_date: string;
  telegram: string;
    phone: string;
    education_format: string;
  position: string;
  password?: string;
};

export function AccountList() {
  const warningAccess = useWarningAccess();
  const warningCounts = useWarningCounts(warningAccess.canView);
  const [warningUser, setWarningUser] = useState<{id:number;name:string}|null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [withoutDepartments, setWithoutDepartments] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [formData, setFormData] = useState<UserFormData | null>(null);
  const [search, setSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const setError = useErrorStore((s) => s.setError);
  const setSuccess = useErrorStore((s) => s.setSuccess);
  const currentUser = useUserStore((s) => s.user);
  const queryClient = useQueryClient();
  const canViewLastSeen = useCanViewCardActivity();
  const navigate = useNavigate();

  // Check permissions using position flags from backend
  // Only users with can_edit_any_user can edit users
  const canManageUsers = useCanEditAnyUser();

  // List is available to all authenticated users. Department filter is sent by id.
  const selectedDepartmentId = departmentFilter ? Number(departmentFilter) : undefined;
  const { data: users, isLoading } = useQuery({
    queryKey: ["users", selectedDepartmentId ?? "all"],
    queryFn: ({ signal }) =>
      getUsers({ signal, departmentId: selectedDepartmentId }),
  });

  const { data: positions = [] } = useQuery({
    queryKey: ["positions"],
    queryFn: ({ signal }) => getPositions({ signal }),
  });

  // Fetch all departments from API for the dropdown
  const { data: allDepartments = [] } = useQuery({
    queryKey: ["departments"],
    queryFn: ({ signal }) => getDepartments({ signal }),
  });

  const editMutation = useMutation({
    mutationFn: (data: {
      userData: Partial<{
        first_name: string;
        last_name: string;
        middle_name: string;
        birth_date: string;
        course: string;
        group: string;
        department: string;
        telegram: string;
    phone: string | null;
    education_format: "бюджет" | "платное" | null;
        login?: string;
        position?: string;
      }>;
      login?: string;
    }) => editUser(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setEditingUser(null);
      setFormData(null);
      setSuccess("Пользователь успешно обновлен");
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Ошибка при сохранении");
    },
  });

  const passwordMutation = useMutation({
    mutationFn: (data: { login: string; newPassword: string }) =>
      changeUserPassword({ login: data.login, newPassword: data.newPassword }),
    onSuccess: () => {
      setFormData({ ...formData!, password: "" });
      setSuccess("Пароль успешно изменен");
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Ошибка при смене пароля");
    },
  });

  const deactivationMutation = useMutation({
    mutationFn: ({ login, activate }: { login: string; activate: boolean }) =>
      activate ? activateUser({ login }) : deactivateUser({ login }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setSuccess("Статус аккаунта обновлен");
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Ошибка при изменении статуса аккаунта");
    },
  });

  const handleEdit = (user: User) => {
    setEditingUser(user);
    // Get department IDs from user.departments array
    const deptIds = user.departments?.map((d) => d.id) || [];
    setFormData({
      first_name: user.first_name || "",
      last_name: user.last_name || "",
      middle_name: user.middle_name || "",
      department_ids: deptIds,
      course: user.course || "",
      group: user.group || "",
      // Parse birth_date properly - handle various formats from backend
      birth_date: user.birth_date
        ? user.birth_date.split("T")[0].split(" ")[0]
        : "",
      telegram: user.telegram || "",
      phone: user.phone || "",
      education_format: user.education_format || "",
      position: user.position_name || "",
      password: "",
    });
  };

  const handleSave = () => {
    if (!editingUser) return;

    const phoneError = contactError(formData!.phone);
    if (phoneError) { setError(phoneError); return; }
    const updateData: Partial<{
      first_name: string;
      last_name: string;
      middle_name: string;
      birth_date: string;
      course: string;
      group: string;
      department_ids: number[];
      telegram: string;
    phone: string | null;
    education_format: "бюджет" | "платное" | null;
      login?: string;
      position?: string;
    }> = {
      login: editingUser.login,
      first_name: formData?.first_name,
      last_name: formData?.last_name,
      middle_name: formData?.middle_name,
      department_ids: formData?.department_ids || [],
      course: formData?.course,
      group: formData?.group,
      // Convert date to ISO format with time component
      birth_date: formData?.birth_date
        ? `${formData.birth_date}T00:00:00`
        : undefined,
      telegram: formData?.telegram,
      ...contactPayload(formData!),
      position: formData?.position,
    };

    editMutation.mutate({ userData: updateData });
  };

  const handlePasswordChange = () => {
    if (!editingUser || !formData?.password) return;
    passwordMutation.mutate({
      login: editingUser.login,
      newPassword: formData.password,
    });
  };

  const filteredUsers = users?.filter((user: User) => {
    if (!matchesUserSearch(user, search)) return false;
    if (withoutDepartments && (user.departments?.length || user.department?.trim())) return false;
    if (showInactive) {
      return user.is_deactivated || !user.is_active;
    }
    return user.is_active && !user.is_deactivated;
  });

  const sortedUsers = useMemo(() => {
    if (!filteredUsers || !sortKey) return filteredUsers;
    const sorted = [...filteredUsers].sort((a, b) => {
      const cmp = compareSortValues(sortValueOf(a, sortKey), sortValueOf(b, sortKey));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [filteredUsers, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const sortIcon = (key: SortKey) => {
    const isActive = sortKey === key;
    const icon = isActive ? (sortDir === "asc" ? "▲" : "▼") : "⇅";
    return (
      <span style={{ marginLeft: "6px", opacity: isActive ? 1 : 0.5, fontSize: "12px" }}>
        {icon}
      </span>
    );
  };

  const minimumLoading = useMinimumLoading(isLoading);
  if (minimumLoading) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginTop: "var(--header-height)",
        }}
      >
        <img alt="racoon" src={racoonLoading} width={256} height={256} />
        <p>Загрузка...</p>
      </div>
    );
  }

  // Helper function to check if user can edit a specific target user
  // Backend: can_edit_any_user flag allows editing any user (except self)
  // Department heads can only edit users in their own department
  const canEditUser = (targetUser: User) => {
    if (!currentUser) return false;

    // Cannot edit yourself
    if (targetUser.login === currentUser.login) return false;

    // Users with can_edit_any_user flag can edit anyone (except themselves)
    if (canManageUsers) return true;

    return false;
  };

  const canDeactivateUser = (targetUser: User) => {
    if (!currentUser || targetUser.login === currentUser.login) return false;
    const positionName = currentUser.position_name?.toLowerCase() || "";
    return (
      positionName === "admin" ||
      positionName === "админ" ||
      positionName === "секретарь" ||
      positionName === "председатель" ||
      positionName === "председатель студсовета" ||
      positionName.startsWith("заместитель председателя") ||
      positionName.startsWith("зам. председателя")
    );
  };

  const handleToggleUserActive = (targetUser: User) => {
    const isInactive = targetUser.is_deactivated || !targetUser.is_active;
    const action = isInactive ? "активировать" : "деактивировать";
    if (!confirm(`${action[0].toUpperCase()}${action.slice(1)} аккаунт ${targetUser.login}?`)) return;
    deactivationMutation.mutate({ login: targetUser.login, activate: isInactive });
  };

  return (
    <div style={{ padding: "20px", marginTop: "var(--header-height)" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "24px",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <h2 style={{ fontSize: "2rem" }}>
          {showInactive ? "Деактивированные пользователи" : "Все пользователи"}
        </h2>
        <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <label style={{display:"flex",flexDirection:"column",gap:4,fontSize:14}}>
            Поиск пользователей
            <input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="ФИО, логин или Миша вместо Михаил" style={{padding:"10px 12px",borderRadius:8,border:"1px solid #ccc",width:"min(320px, 75vw)"}}/>
          </label>
          {search && <button type="button" onClick={()=>setSearch("")} style={{padding:"8px 12px",borderRadius:8}}>Очистить поиск</button>}
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}><input type="checkbox" checked={withoutDepartments} onChange={e => { setWithoutDepartments(e.target.checked); if (e.target.checked) setDepartmentFilter(""); }} /> Нет отделов</label>
          <select
            value={departmentFilter}
            onChange={(e) => { setDepartmentFilter(e.target.value); setWithoutDepartments(false); }}
            className="select-sm"
            style={{
              appearance: "none",
              backgroundColor: "white",
              padding: "8px 36px 8px 12px",
              borderRadius: "6px",
              border: "1px solid #ccc",
              fontSize: "14px",
              color: "#2c3e50",
              cursor: "pointer",
              backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23686ACF' d='M6 8L1 3h10z'/%3E%3C/svg%3E")`,
              backgroundRepeat: "no-repeat",
              backgroundPosition: "right 10px center",
            }}
          >
            <option value="">Все отделы</option>
            {allDepartments.map((dept: Department) => (
              <option key={dept.id} value={String(dept.id)}>
                {dept.name}
              </option>
            ))}
          </select>
          <Button
            label={
              showInactive ? "Показать активных" : "Показать деактивированных"
            }
            fillColor
            style={{ border: "none" }}
            onClick={() => setShowInactive(!showInactive)}
          />
        </div>
      </div>

      {search && <p role="status">Найдено: {filteredUsers?.length ?? 0}{!filteredUsers?.length && " · Попробуйте другое имя или логин."}</p>}
      <div className="table-scroll">
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          backgroundColor: "var(--color-alabaster-grey)",
          borderRadius: "10px",
          overflow: "hidden",
        }}
      >
        <thead>
          <tr style={{ backgroundColor: "#686ACF", color: "white" }}>
            <th
              style={{ padding: "12px", textAlign: "left", cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
              onClick={() => handleSort("name")}
            >
              ФИО{sortIcon("name")}
            </th>
            <th style={{ padding: "12px", textAlign: "left" }}>Логин</th>
            <th style={{ padding: "12px", textAlign: "left" }}>Отдел</th>
            <th
              style={{ padding: "12px", textAlign: "left", cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
              onClick={() => handleSort("course")}
            >
              Курс{sortIcon("course")}
            </th>
            <th
              style={{ padding: "12px", textAlign: "left", cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
              onClick={() => handleSort("group")}
            >
              Группа{sortIcon("group")}
            </th>
            <th
              style={{ padding: "12px", textAlign: "left", cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
              onClick={() => handleSort("position")}
            >
              Должность{sortIcon("position")}
            </th>
            <th style={{ padding: "12px", textAlign: "left" }}>Телефон</th>
<th style={{ padding: "12px", textAlign: "left" }}>Форма обучения</th>
<th style={{ padding: "12px", textAlign: "left" }}>Telegram</th>
            {warningAccess.canView && <th style={{padding:"12px",textAlign:"left"}}>Предупреждения</th>}
            {canViewLastSeen && (
              <th
                style={{ padding: "12px", textAlign: "left", cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                onClick={() => handleSort("lastSeen")}
              >
                Последний визит{sortIcon("lastSeen")}
              </th>
            )}
            <th style={{ padding: "12px", textAlign: "left" }}>Статус</th>
            <th style={{ padding: "12px", textAlign: "center" }}>Действия</th>
          </tr>
        </thead>
        <tbody>
          {sortedUsers?.map((user: User) => (
            <tr
              key={user.id}
              style={{
                borderBottom: "1px solid #ccc",
                opacity: user.is_active && !user.is_deactivated ? 1 : 0.6,
              }}
            >
              <td style={{ padding: "12px" }}>
                <span
                  onClick={() => navigate(`/user/${user.login}`)}
                  style={{
                    color: "#686ACF",
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  {user.last_name} {user.first_name} {user.middle_name || ""}
                </span>
              </td>
              <td style={{ padding: "12px" }}>{user.login}</td>
              <td style={{ padding: "12px" }}>
                {user.departments && user.departments.length > 0
                  ? user.departments.map((dept) => dept.name).join(", ")
                  : user.department || "-"}
              </td>
              <td style={{ padding: "12px" }}>{user.course || "-"}</td>
              <td style={{ padding: "12px" }}>{user.group || "-"}</td>
              <td style={{ padding: "12px" }}>{user.position_name || "-"}</td>
              <td style={{ padding: "12px" }}>{user.phone ? <a href={`tel:${user.phone.replace(/[^+0-9]/g, "")}`}>{user.phone}</a> : "Не указан"}</td>
<td style={{ padding: "12px" }}>{user.education_format || "Не указан"}</td>
<td style={{ padding: "12px" }}>
                {user.telegram ? (
                  <a
                    href={`https://t.me/${user.telegram.replace(/^@/, "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#686ACF", textDecoration: "underline" }}
                  >
                    {user.telegram}
                  </a>
                ) : (
                  "-"
                )}
              </td>
              {warningAccess.canView && <td style={{padding:"12px"}}>
                <button className="warning-list-count" type="button" aria-label={`Предупреждения: ${user.last_name} ${user.first_name}`}
                  onClick={()=>setWarningUser({id:user.id,name:`${user.last_name} ${user.first_name}`})}>
                  {warningCounts.error ? "—" : warningCounts.isPending ? "…" : warningCounts.data?.[String(user.id)] || 0}
                </button>
              </td>}
              {canViewLastSeen && (
                <td style={{ padding: "12px", whiteSpace: "nowrap" }}>
                  {formatDateTime(user.last_seen_at)}
                </td>
              )}
              <td style={{ padding: "12px" }}>
                <span
                  style={{
                    padding: "4px 8px",
                    borderRadius: "4px",
                    backgroundColor:
                      user.is_active && !user.is_deactivated
                        ? "#4CAF50"
                        : "#f44336",
                    color: "white",
                    fontSize: "12px",
                  }}
                >
                  {user.is_active && !user.is_deactivated
                    ? "Активен"
                    : "Деактивирован"}
                </span>
              </td>
              <td
                style={{
                  padding: "12px",
                  display: "flex",
                  gap: "8px",
                  justifyContent: "center",
                  flexWrap: "wrap",
                }}
              >
                {canEditUser(user) && (
                  <Button
                    label="Ред."
                    fillColor
                    style={{ border: "none", padding: "6px 12px", fontSize: "14px" }}
                    onClick={() => handleEdit(user)}
                  />
                )}
                {canDeactivateUser(user) && (
                  <Button
                    label={user.is_deactivated || !user.is_active ? "Актив." : "Деакт."}
                    fillColor
                    style={{
                      border: "none",
                      padding: "6px 12px",
                      fontSize: "14px",
                      backgroundColor: user.is_deactivated || !user.is_active ? "#4CAF50" : "#f44336",
                    }}
                    onClick={() => handleToggleUserActive(user)}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      {warningUser && warningAccess.canView && <WarningHistoryDialog userId={warningUser.id} name={warningUser.name}
        canManage={warningAccess.canManage} onClose={()=>setWarningUser(null)} />}

      {editingUser && formData && (
        <ModalWrapper
          setIsOpen={() => {
            setEditingUser(null);
            setFormData(null);
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              maxHeight: "80vh",
              overflowY: "auto",
              padding: "20px",
            }}
          >
            <h3>
              Редактирование пользователя: {editingUser.last_name}{" "}
              {editingUser.first_name}
            </h3>

            {/* Password Change Section */}
            <div
              style={{
                padding: "16px",
                backgroundColor: "#686ACF",
                borderRadius: "8px",
                marginBottom: "16px",
              }}
            >
              <h4 style={{ margin: "0 0 12px 0", fontSize: "16px" }}>
                Смена пароля
              </h4>
              <div
                style={{ display: "flex", gap: "12px", alignItems: "flex-end" }}
              >
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <label style={{ fontSize: "14px", fontWeight: 600 }}>
                    Новый пароль
                  </label>
                  <input
                    type="password"
                    value={formData.password || ""}
                    onChange={(e) =>
                      setFormData({ ...formData, password: e.target.value })
                    }
                    placeholder="Введите новый пароль"
                    style={{
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid #ccc",
                      fontSize: "14px",
                    }}
                  />
                </div>
                <Button
                  label="Изменить пароль"
                  fillColor
                  onClick={handlePasswordChange}
                  style={{ backgroundColor: "#ff9800", border: "none" }}
                />
              </div>
            </div>

            {/* User Data Section */}
            <div
              className="form-grid-2"
              style={{
                gap: "12px",
              }}
            >
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Фамилия
                </label>
                <input
                  type="text"
                  value={formData.last_name}
                  onChange={(e) =>
                    setFormData({ ...formData, last_name: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>Имя</label>
                <input
                  type="text"
                  value={formData.first_name}
                  onChange={(e) =>
                    setFormData({ ...formData, first_name: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Отчество
                </label>
                <input
                  type="text"
                  value={formData.middle_name}
                  onChange={(e) =>
                    setFormData({ ...formData, middle_name: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Отделы
                </label>
                <MultiSelect
                  options={allDepartments.map(
                    (dept: { id: number; name: string }) => ({
                      value: String(dept.id),
                      label: dept.name,
                    }),
                  )}
                  selectedValues={formData?.department_ids.map(String) || []}
                  onChange={(values: string[]) => {
                    setFormData({
                      ...formData,
                      department_ids: values.map(Number),
                    });
                  }}
                  placeholder="Выберите отделы"
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Должность
                </label>
                <select
                  value={formData.position}
                  onChange={(e) =>
                    setFormData({ ...formData, position: e.target.value })
                  }
                  style={{
                    appearance: "none",
                    backgroundColor: "white",
                    padding: "8px 36px 8px 12px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                    color: "#2c3e50",
                    cursor: "pointer",
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%23686ACF' d='M6 8L1 3h10z'/%3E%3C/svg%3E")`,
                    backgroundRepeat: "no-repeat",
                    backgroundPosition: "right 10px center",
                  }}
                >
                  {positions.map((pos: Position) => (
                    <option key={pos.id} value={pos.name}>
                      {pos.name}
                    </option>
                  ))}
                </select>
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Курс
                </label>
                <input
                  type="text"
                  value={formData.course}
                  onChange={(e) =>
                    setFormData({ ...formData, course: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Группа
                </label>
                <input
                  type="text"
                  value={formData.group}
                  onChange={(e) =>
                    setFormData({ ...formData, group: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
              <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Дата рождения
                </label>
                <input
                  type="date"
                  value={formData.birth_date}
                  onChange={(e) =>
                    setFormData({ ...formData, birth_date: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
              <AccountContactFields phone={formData.phone} education_format={formData.education_format} onChange={value => setFormData({ ...formData, ...value })} />
          <div
                style={{ display: "flex", flexDirection: "column", gap: "4px" }}
              >
                <label style={{ fontSize: "14px", fontWeight: 600 }}>
                  Telegram
                </label>
                <input
                  type="text"
                  value={formData.telegram}
                  onChange={(e) =>
                    setFormData({ ...formData, telegram: e.target.value })
                  }
                  style={{
                    padding: "8px",
                    borderRadius: "6px",
                    border: "1px solid #ccc",
                    fontSize: "14px",
                  }}
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div
              style={{
                display: "flex",
                gap: "12px",
                justifyContent: "flex-end",
                paddingTop: "16px",
                borderTop: "1px solid #ccc",
                marginTop: "16px",
              }}
            >
              <Button
                label="Отмена"
                fillColor
                onClick={() => {
                  setEditingUser(null);
                  setFormData(null);
                }}
              />
              <Button
                label="Сохранить"
                fillColor
                onClick={handleSave}
                style={{ backgroundColor: "#4CAF50" }}
              />
            </div>
          </div>
        </ModalWrapper>
      )}
    </div>
  );
}
