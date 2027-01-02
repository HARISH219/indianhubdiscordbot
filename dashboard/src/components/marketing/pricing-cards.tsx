"use client";

import * as React from "react";
import { Check, Sparkles } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { PLANS, PLAN_ORDER } from "@/lib/plans";
import { cn } from "@/lib/utils";

export function PricingCards({ compact = false }: { compact?: boolean }) {
  const [yearly, setYearly] = React.useState(false);

  return (
    <div>
      <div className="mb-8 flex items-center justify-center gap-3">
        <span className={cn("text-sm", !yearly ? "text-snow" : "text-muted-foreground")}>Monthly</span>
        <Switch checked={yearly} onCheckedChange={setYearly} aria-label="Toggle yearly billing" />
        <span className={cn("text-sm", yearly ? "text-snow" : "text-muted-foreground")}>
          Yearly <Badge variant="success" className="ml-1">Save ~17%</Badge>
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {PLAN_ORDER.map((tier) => {
          const plan = PLANS[tier];
          const price = yearly ? plan.priceYearly : plan.priceMonthly;
          return (
            <Card
              key={tier}
              className={cn(
                "relative flex h-full flex-col p-6",
                plan.highlighted && "border-primary/50 bg-secondary"
              )}
            >
              {plan.highlighted && (
                <Badge className="absolute -top-3 left-6">
                  <Sparkles className="size-3" /> Most selected
                </Badge>
              )}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-snow">{plan.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{tier}</span>
              </div>
              <div className="mt-6 flex items-end gap-1 border-b border-border pb-6">
                <span className="text-4xl font-bold tracking-tight text-snow">
                  {price === 0 ? "Free" : `$${price}`}
                </span>
                {price > 0 && <span className="mb-1 text-sm text-muted-foreground">/{yearly ? "yr" : "mo"}</span>}
              </div>
              {!compact && (
                <ul className="mt-6 flex-1 space-y-2.5">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-sm text-frost">
                      <Check className="mt-0.5 size-4 shrink-0 text-success" />
                      {feature}
                    </li>
                  ))}
                </ul>
              )}
              <Button asChild variant={plan.highlighted ? "default" : "secondary"} className="mt-6 w-full">
                <Link href="/login">{tier === "FREE" ? "Start free" : `Choose ${plan.name}`}</Link>
              </Button>
            </Card>
          );
        })}
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">
        Plan prices are configurable from the admin panel.
      </p>
    </div>
  );
}
