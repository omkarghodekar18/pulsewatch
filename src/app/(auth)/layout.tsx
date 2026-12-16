import Link from "next/link";
import { Activity } from "lucide-react";
import { APP_NAME } from "@/shared/constants";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Activity className="size-5" aria-hidden />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{APP_NAME}</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Price alerts that actually reach you
            </p>
          </div>
        </div>
        {children}
        <p className="mt-8 text-center text-xs text-muted-foreground">
          <Link href="/login" className="hover:text-foreground">
            Sign in
          </Link>
          <span className="mx-2">·</span>
          <Link href="/register" className="hover:text-foreground">
            Create account
          </Link>
        </p>
      </div>
    </div>
  );
}
