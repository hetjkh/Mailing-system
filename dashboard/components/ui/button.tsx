import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Button({
  className,
  variant = "glass",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "glass" | "ink" | "ghost" }) {
  return (
    <button
      className={cn(
        "cb-btn",
        variant === "ink" && "cb-btn-ink",
        variant === "ghost" && "cb-btn-ghost",
        className,
      )}
      {...props}
    />
  );
}
