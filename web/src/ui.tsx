import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { RefreshCw } from "lucide-react";

type HeadingProps = {
  title: string;
  description?: string;
  children?: ReactNode;
};
export function PageHeading({ title, description, children }: HeadingProps) {
  return (
    <div className="pageHeading mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      )}
    </div>
  );
}

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "secondary" | "danger";
};
export function Button({
  variant = "secondary",
  type = "button",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`control ${variant} ${className}`}
      {...props}
    />
  );
}

export function RefreshButton(
  props: Pick<ButtonProps, "disabled" | "onClick">,
) {
  return (
    <Button {...props}>
      <RefreshCw size={15} aria-hidden />
      Refresh
    </Button>
  );
}

type MinuteProps = Pick<
  ComponentPropsWithoutRef<"input">,
  "defaultValue" | "disabled"
> & {
  name: string;
  label: string;
  allowZero?: boolean;
};
export function MinutesField({
  label,
  allowZero = false,
  ...props
}: MinuteProps) {
  return (
    <label>
      {label}
      <input
        type="number"
        required
        min={allowZero ? 0 : 1}
        max={525600}
        {...props}
      />
    </label>
  );
}
