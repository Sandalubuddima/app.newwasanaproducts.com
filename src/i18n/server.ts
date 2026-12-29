import { cookies } from "next/headers";
import { dictionaryFor, LANG_COOKIE } from ".";

export const getI18n = async () => dictionaryFor((await cookies()).get(LANG_COOKIE)?.value);
