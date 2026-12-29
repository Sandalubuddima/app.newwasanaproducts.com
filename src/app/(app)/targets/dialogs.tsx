"use client";

import { Pencil, Plus } from "lucide-react";
import { CheckField, FormDialog, SelectField, text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import type { TargetRow } from "@/server/queries";

export type ProductRow = { id: string; name: string; unit: string; active: boolean };
type EmployeeOption = { id: string; employeeNo: string; name: string };

export function TargetDialog({
  target,
  date,
  employees,
  products,
}: {
  target?: TargetRow;
  date: string;
  employees: EmployeeOption[];
  products: ProductRow[];
}) {
  const { t } = useI18n();
  // When editing, the person and product stay the same: add a new target for a different one.
  return (
    <FormDialog
      title={target ? t.editTarget : t.addTarget}
      description={target && `${target.employeeName} · ${target.productName}`}
      trigger={
        target ? <Button variant="outline" size="sm" aria-label={`${t.edit}: ${target.employeeName}, ${target.productName}`} /> : <Button />
      }
      triggerContent={
        target ? (
          <>
            <Pencil aria-hidden />
            {t.edit}
          </>
        ) : (
          <>
            <Plus aria-hidden />
            {t.addTarget}
          </>
        )
      }
      method={target ? "PUT" : "POST"}
      url={target ? `/api/targets/${target.id}` : "/api/targets"}
      toBody={(form) => ({
        employeeId: target?.employeeId ?? text(form, "employeeId"),
        productId: target?.productId ?? text(form, "productId"),
        date,
        targetQty: Number(text(form, "targetQty")),
        completedQty: Number(text(form, "completedQty")),
      })}
    >
      {!target && (
        <>
          <SelectField label={t.employees} name="employeeId" required>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeNo} · {e.name}
              </option>
            ))}
          </SelectField>
          <SelectField label={t.product} name="productId" required>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.unit})
              </option>
            ))}
          </SelectField>
        </>
      )}
      <div className="grid grid-cols-2 gap-4">
        <TextField label={t.targetQty} name="targetQty" type="number" inputMode="decimal" min={0.01} max={9999999} step={0.01} required defaultValue={target?.target} />
        <TextField label={t.completedQty} name="completedQty" type="number" inputMode="decimal" min={0} max={9999999} step={0.01} required defaultValue={target?.completed ?? 0} />
      </div>
    </FormDialog>
  );
}

export function ProductDialog({ product }: { product?: ProductRow }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={product ? t.editProduct : t.addProduct}
      trigger={
        product ? <Button variant="ghost" size="icon" aria-label={`${t.edit}: ${product.name}`} /> : <Button variant="outline" />
      }
      triggerContent={
        product ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            {t.addProduct}
          </>
        )
      }
      method={product ? "PUT" : "POST"}
      url={product ? `/api/products/${product.id}` : "/api/products"}
      toBody={(form) => ({ name: text(form, "name"), unit: text(form, "unit"), active: product ? form.has("active") : true })}
    >
      <TextField label={t.name} name="name" defaultValue={product?.name} required maxLength={80} />
      <TextField label={t.unit} name="unit" defaultValue={product?.unit} required maxLength={20} help={t.unitHelp} />
      {product && <CheckField label={t.active} name="active" defaultChecked={product.active} />}
    </FormDialog>
  );
}
