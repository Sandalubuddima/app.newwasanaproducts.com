"use client";

import { createContext, use, type ReactNode } from "react";
import { dictionaryFor, type Lang } from ".";

const LangContext = createContext<Lang>("si");

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext value={lang}>{children}</LangContext>;
}

export const useI18n = () => dictionaryFor(use(LangContext));
