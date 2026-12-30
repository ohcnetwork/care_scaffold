import { Link } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import Page from "./Page";

/** The host renders this slot in the facility actions menu. */
export default function FacilityHomeActions({
  className,
}: {
  className?: string;
}) {
  const { t } = useTranslation();

  return (
    <Page>
      <Link
        to="/__PLUGIN_ROUTE__"
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), className)}
      >
        {t("__I18N_PREFIX__action_label")}
        <ArrowRightIcon aria-hidden="true" />
      </Link>
    </Page>
  );
}
