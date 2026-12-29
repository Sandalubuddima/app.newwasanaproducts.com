"use client";

import { Pencil, Plus } from "lucide-react";
import { CheckField, FormDialog, SelectField, text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import type { Role } from "@/services/permissions";

const ROLES: Role[] = ["OWNER", "MANAGER", "ACCOUNTANT"];

export function UserDialog({ user }: { user?: { id: string; name: string; email: string; role: Role; active: boolean } }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={user ? t.editUser : t.addUser}
      description={user?.email}
      trigger={user ? <Button variant="outline" size="sm" aria-label={`${t.edit}: ${user.name}`} /> : <Button />}
      triggerContent={
        user ? (
          <>
            <Pencil aria-hidden />
            {t.edit}
          </>
        ) : (
          <>
            <Plus aria-hidden />
            {t.addUser}
          </>
        )
      }
      method={user ? "PUT" : "POST"}
      url={user ? `/api/users/${user.id}` : "/api/users"}
      toBody={(form) => ({
        name: text(form, "name"),
        role: text(form, "role"),
        password: text(form, "password"),
        ...(user ? { active: form.has("active") } : { email: text(form, "email") }),
      })}
    >
      <TextField label={t.name} name="name" defaultValue={user?.name} required maxLength={80} autoComplete="off" />
      {!user && <TextField label={t.email} name="email" type="email" required autoComplete="off" />}
      <SelectField label={t.role} name="role" defaultValue={user?.role ?? "ACCOUNTANT"}>
        {ROLES.map((role) => (
          <option key={role} value={role}>
            {t[`role_${role}`]}
          </option>
        ))}
      </SelectField>
      <TextField
        label={user ? t.newPassword : t.password}
        name="password"
        type="password"
        minLength={10}
        maxLength={128}
        required={!user}
        autoComplete="new-password"
        help={user ? `${t.passwordHelp} ${t.passwordKeep}` : t.passwordHelp}
      />
      {user && <CheckField label={t.active} name="active" defaultChecked={user.active} />}
    </FormDialog>
  );
}
