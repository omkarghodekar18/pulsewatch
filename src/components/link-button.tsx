import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { VariantProps } from "class-variance-authority";

type LinkButtonProps = VariantProps<typeof buttonVariants> &
  Omit<React.ComponentProps<typeof Link>, "href" | "className"> & {
    href: string;
    className?: string;
  };

/**
 * Link styled as a button — the Base UI-based Button does not use Radix
 * Slot/asChild, so anchor-styled CTAs go through this wrapper.
 */
export function LinkButton({ className, variant, size, ...props }: LinkButtonProps) {
  return (
    <Link
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
