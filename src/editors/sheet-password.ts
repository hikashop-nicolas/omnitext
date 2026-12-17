import { t } from "../i18n";
import { askPassword } from "./ui/password-dialog";

/** The app's password dialog for an encrypted workbook; null when it is cancelled. */
export function askWorkbookPassword(wrong: boolean): Promise<string | null> {
  return askPassword({ title: t("sheet.passwordTitle"), label: t("sheet.passwordLabel"), ok: t("sheet.passwordOpen"), wrong, wrongText: t("sheet.passwordWrong") });
}
