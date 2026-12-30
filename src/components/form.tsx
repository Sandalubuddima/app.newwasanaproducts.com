"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useId, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n/client";
import { sendJson, type RequestResult } from "@/lib/request";
import { cn } from "@/lib/utils";

export const InvalidFields = createContext<string[]>([]);

type FormDialogProps = {
  title: string;
  description?: string;
  trigger: ReactElement;
  triggerContent: ReactNode;
  method: "POST" | "PUT";
  url: string;
  toBody: (form: FormData) => unknown;
  children: ReactNode;
  submitLabel?: string;
  /** Another action such as delete or undo. `run` shows its result like a normal save. */
  extra?: (run: (action: () => Promise<RequestResult>, message: string) => void, pending: boolean) => ReactNode;
};

/** A dialog with a form that saves to our API, shows errors inside and refreshes the page. */
export function FormDialog(props: FormDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={props.trigger}>{props.triggerContent}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <FormBody {...props} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function FormBody({ title, description, method, url, toBody, children, submitLabel, extra, close }: FormDialogProps & { close: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; fields: string[] } | null>(null);

  async function run(action: () => Promise<RequestResult>, message: string) {
    setPending(true);
    setError(null);
    const result = await action();
    setPending(false);
    if (!result.ok) return setError(result);
    toast.success(message);
    close();
    router.refresh();
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const body = toBody(new FormData(event.currentTarget));
        void run(() => sendJson(t, method, url, body), t.saved);
      }}
      className="grid gap-5"
    >
      <DialogHeader className="pr-10">
        <DialogTitle className="text-lg leading-snug">{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <InvalidFields value={error?.fields ?? []}>
        <div className="grid gap-4">{children}</div>
      </InvalidFields>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error.message}
        </p>
      )}
      {extra?.((action, message) => void run(action, message), pending)}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close} disabled={pending}>
          {t.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {submitLabel ?? t.save}
        </Button>
      </DialogFooter>
    </form>
  );
}

type FieldProps = { label: string; name: string; help?: string };

function FieldFrame({
  label,
  name,
  help,
  children,
}: FieldProps & { children: (props: { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  const invalid = use(InvalidFields).includes(name);
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, name, "aria-invalid": invalid, "aria-describedby": help ? `${id}-help` : undefined })}
      {help && (
        <p id={`${id}-help`} className="text-sm text-muted-foreground">
          {help}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, name, help, ...props }: FieldProps & ComponentProps<"input">) {
  return (
    <FieldFrame label={label} name={name} help={help}>
      {(field) => <Input {...props} {...field} />}
    </FieldFrame>
  );
}

export function TextAreaField({ label, name, help, ...props }: FieldProps & ComponentProps<"textarea">) {
  return (
    <FieldFrame label={label} name={name} help={help}>
      {(field) => <Textarea {...props} {...field} />}
    </FieldFrame>
  );
}

export const selectClass =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

export function SelectField({ label, name, help, className, ...props }: FieldProps & ComponentProps<"select">) {
  return (
    <FieldFrame label={label} name={name} help={help}>
      {(field) => <select {...props} {...field} className={cn(selectClass, className)} />}
    </FieldFrame>
  );
}

export function CheckField({ label, ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-1 has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
      <input type="checkbox" className="size-5 shrink-0 accent-primary outline-none" {...props} />
      <span>{label}</span>
    </label>
  );
}

export const text = (form: FormData, name: string) => String(form.get(name) ?? "");
