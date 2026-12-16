"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { api, ApiClientError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const schema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
});
type ForgotForm = z.infer<typeof schema>;

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotForm>({ resolver: zodResolver(schema), defaultValues: { email: "" } });

  const onSubmit = async (values: ForgotForm) => {
    setSubmitting(true);
    try {
      const result = await api.post<{ sent: boolean; devToken?: string }>(
        "/api/v1/auth/forgot-password",
        values,
      );
      setSent(true);
      if (result.devToken) setDevToken(result.devToken);
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Request failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <h2 className="text-lg font-semibold tracking-tight">Reset your password</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">
        We&apos;ll issue a one-time reset token for your account.
      </p>

      {sent ? (
        <div className="mt-6 space-y-4">
          <Alert>
            <AlertTitle>Check your email</AlertTitle>
            <AlertDescription>
              If an account exists for this address, a reset token was issued.
            </AlertDescription>
          </Alert>
          {devToken && (
            <Alert>
              <AlertTitle>Development mode</AlertTitle>
              <AlertDescription className="space-y-2">
                <p className="text-[13px]">
                  No email transport is configured, so the one-time token is shown here:
                </p>
                <code className="block break-all rounded-md bg-muted px-2 py-1.5 text-xs">
                  {devToken}
                </code>
                <Link
                  href={`/reset-password?token=${encodeURIComponent(devToken)}`}
                  className="block text-[13px] font-medium text-primary hover:underline"
                >
                  Continue to reset →
                </Link>
              </AlertDescription>
            </Alert>
          )}
        </div>
      ) : (
        <>
          <form className="mt-6 space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" {...register("email")} />
              {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Send reset token
            </Button>
          </form>
          <p className="mt-5 text-center text-[13px] text-muted-foreground">
            <Link href="/login" className="hover:text-foreground">
              Back to sign in
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
