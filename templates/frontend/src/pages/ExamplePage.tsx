import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { API } from "@/utils/api";

/** The host mounts manifest routes in its signed-in staff layout. */
export default function ExamplePage() {
  const { t } = useTranslation();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["__PLUGIN_SNAKE__", "config"],
    queryFn: API.config,
    retry: false,
  });

  return (
    <div className="p-6">
      <h1 className="text-xl font-semibold">{t("__I18N_PREFIX__page_title")}</h1>
      {isError ? (
        <div role="alert" className="mt-2">
          <p className="mb-2 text-sm text-muted-foreground">
            {t("__I18N_PREFIX__config_error")}
          </p>
          <Button size="sm" onClick={() => refetch()}>
            {t("__I18N_PREFIX__retry")}
          </Button>
        </div>
      ) : (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {isPending
            ? t("__I18N_PREFIX__loading")
            : data.enabled
              ? t("__I18N_PREFIX__enabled")
              : t("__I18N_PREFIX__disabled")}
        </p>
      )}
    </div>
  );
}
