"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, Plus, Timer, Repeat } from "lucide-react";
import { api, ApiClientError } from "@/lib/api";
import {
  EXPIRY_PRESETS,
  REPEAT_PRESETS,
  MIN_ALERT_EXPIRY_MS,
  MIN_REPEAT_INTERVAL_SECONDS,
  MAX_REPEAT_INTERVAL_SECONDS,
} from "@/shared/constants";
import type { AlertDto, AssetWithQuoteDto } from "@/shared/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseDuration } from "@/shared/duration";

const formSchema = z
  .object({
    assetSymbol: z.string().min(1, "Choose an asset"),
    condition: z.enum(["ABOVE", "BELOW"]),
    targetPrice: z
      .string()
      .trim()
      .min(1, "Enter a target price")
      .regex(/^\d{1,14}(\.\d{1,12})?$/, "Enter a valid positive number"),
    expiryPreset: z.enum(["30m", "2h", "6h", "1d", "3d", "custom"]),
    customExpiry: z.string().optional(),
    repeatIntervalSeconds: z.number().int().min(MIN_REPEAT_INTERVAL_SECONDS).max(MAX_REPEAT_INTERVAL_SECONDS),
  })
  .superRefine((values, ctx) => {
    if (values.expiryPreset !== "custom") return;
    if (!values.customExpiry) {
      ctx.addIssue({
        code: "custom",
        path: ["customExpiry"],
        message: "Pick a date and time",
      });
      return;
    }
    const date = new Date(values.customExpiry);
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now() + 30_000) {
      ctx.addIssue({
        code: "custom",
        path: ["customExpiry"],
        message: "Expiry must be in the future",
      });
    }
  });

type AlertFormValues = z.infer<typeof formSchema>;

export function AlertForm({
  assets,
  defaultAsset,
  onCreated,
}: {
  assets: AssetWithQuoteDto[];
  defaultAsset?: string | null;
  onCreated?: (alert: AlertDto) => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<AlertFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      assetSymbol:
        defaultAsset && assets.some((a) => a.symbol === defaultAsset)
          ? defaultAsset
          : (assets[0]?.symbol ?? ""),
      condition: "BELOW",
      targetPrice: "",
      expiryPreset: "2h",
      customExpiry: "",
      repeatIntervalSeconds: 60,
    },
  });

  // react-hook-form is the standard shadcn form stack; the compiler lint
  // flags external form libraries but they are runtime-safe here.
  // eslint-disable-next-line react-hooks/incompatible-library
  const assetSymbol = watch("assetSymbol");
  const condition = watch("condition");
  const expiryPreset = watch("expiryPreset");

  const selectedAsset = useMemo(
    () => assets.find((asset) => asset.symbol === assetSymbol),
    [assets, assetSymbol],
  );

  // Prefill target price with the current price for a natural starting point.
  const prefillTarget = () => {
    if (!selectedAsset?.quote) {
      toast.info("No live price yet for this asset — type a target manually.");
      return;
    }
    setValue("targetPrice", selectedAsset.quote.price, { shouldValidate: true });
  };

  useEffect(() => {
    if (assets.length === 0) return;
    // Once assets arrive: honor ?asset= prefill, else fall back to the first.
    const wanted =
      defaultAsset && assets.some((asset) => asset.symbol === defaultAsset)
        ? defaultAsset
        : assetSymbol;
    if (!wanted || !assets.some((asset) => asset.symbol === wanted)) {
      setValue("assetSymbol", assets[0]!.symbol, { shouldValidate: false });
    } else if (wanted !== assetSymbol) {
      setValue("assetSymbol", wanted, { shouldValidate: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets, defaultAsset]);

  const onSubmit = async (values: AlertFormValues) => {
    const expiryAt =
      values.expiryPreset === "custom"
        ? new Date(values.customExpiry!)
        : new Date(Date.now() + (parseDuration(values.expiryPreset)?.milliseconds ?? 0));

    if (expiryAt.getTime() - Date.now() < MIN_ALERT_EXPIRY_MS) {
      toast.error("Expiry must be at least 1 minute ahead.");
      return;
    }

    setSubmitting(true);
    try {
      const alert = await api.post<AlertDto>("/api/v1/alerts", {
        assetSymbol: values.assetSymbol,
        condition: values.condition,
        targetPrice: values.targetPrice,
        expiryAt: expiryAt.toISOString(),
        repeatIntervalSeconds: values.repeatIntervalSeconds,
      });
      toast.success(
        `Alert set — ${alert.asset.symbol} ${alert.condition === "ABOVE" ? "above" : "below"} ${alert.targetPrice}`,
      );
      reset({
        ...values,
        targetPrice: "",
      });
      onCreated?.(alert);
    } catch (error) {
      if (error instanceof ApiClientError && error.details) {
        const details = error.details as { issues?: Array<{ path: string; message: string }> };
        if (details.issues?.length) {
          toast.error(details.issues[0]!.message);
          return;
        }
      }
      toast.error(error instanceof ApiClientError ? error.message : "Could not create the alert");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="gap-0">
      <CardHeader className="border-b border-border pb-4">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <Plus className="size-4 text-primary" aria-hidden />
          New alert
        </CardTitle>
      </CardHeader>
      <CardContent className="p-5">
        <form className="space-y-5" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="alert-asset">Asset</Label>
              <Select
                value={assetSymbol}
                onValueChange={(value) => value !== null && setValue("assetSymbol", value, { shouldValidate: true })}
              >
                <SelectTrigger id="alert-asset">
                  <SelectValue placeholder="Select asset" />
                </SelectTrigger>
                <SelectContent>
                  {assets.map((asset) => (
                    <SelectItem key={asset.symbol} value={asset.symbol}>
                      {asset.symbol} · {asset.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.assetSymbol && (
                <p className="text-xs text-destructive">{errors.assetSymbol.message}</p>
              )}
              {selectedAsset?.quote && (
                <p className="text-[11px] text-muted-foreground">
                  Current: {selectedAsset.quote.price} USD
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label>Condition</Label>
              <RadioGroup
                value={condition}
                onValueChange={(value) => setValue("condition", value as "ABOVE" | "BELOW")}
                className="grid grid-cols-2 gap-2"
              >
                <Label
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-[13px] transition-colors has-[button[data-state=checked]]:border-primary/50 has-[button[data-state=checked]]:bg-primary/5"
                >
                  <RadioGroupItem value="ABOVE" />
                  Rises above
                </Label>
                <Label
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-[13px] transition-colors has-[button[data-state=checked]]:border-primary/50 has-[button[data-state=checked]]:bg-primary/5"
                >
                  <RadioGroupItem value="BELOW" />
                  Falls below
                </Label>
              </RadioGroup>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="alert-target">Target price (USD)</Label>
              <div className="flex gap-2">
                <Input
                  id="alert-target"
                  inputMode="decimal"
                  placeholder={condition === "ABOVE" ? "e.g. 100000" : "e.g. 3200"}
                  {...register("targetPrice")}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-9 shrink-0"
                  onClick={prefillTarget}
                  title="Use current price"
                >
                  Use current
                </Button>
              </div>
              {errors.targetPrice && (
                <p className="text-xs text-destructive">{errors.targetPrice.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="alert-expiry">
                <span className="flex items-center gap-1.5">
                  <Timer className="size-3.5 text-muted-foreground" aria-hidden />
                  Expires
                </span>
              </Label>
              <Select
                value={expiryPreset}
                onValueChange={(value) => value !== null && setValue("expiryPreset", value as AlertFormValues["expiryPreset"])}
              >
                <SelectTrigger id="alert-expiry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXPIRY_PRESETS.map((preset) => (
                    <SelectItem key={preset.value} value={preset.value}>
                      {preset.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {expiryPreset === "custom" && (
                <Input
                  type="datetime-local"
                  className="mt-2"
                  {...register("customExpiry")}
                />
              )}
              {errors.customExpiry && (
                <p className="text-xs text-destructive">{errors.customExpiry.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="alert-repeat">
              <span className="flex items-center gap-1.5">
                <Repeat className="size-3.5 text-muted-foreground" aria-hidden />
                Reminder interval (after trigger)
              </span>
            </Label>
            <Select
              value={String(watch("repeatIntervalSeconds"))}
              onValueChange={(value) => value !== null && setValue("repeatIntervalSeconds", Number(value))}
            >
              <SelectTrigger id="alert-repeat" className="max-w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPEAT_PRESETS.map((preset) => (
                  <SelectItem key={preset.value} value={String(preset.value)}>
                    {preset.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              After the alert triggers you&apos;ll get a Telegram notification every interval
              until you pause or stop it, or it expires.
            </p>
          </div>

          <Button type="submit" className="w-full sm:w-auto" disabled={submitting}>
            {submitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Create alert
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
