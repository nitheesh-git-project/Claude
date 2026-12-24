import { spoken, type SessionLanguage } from "@/lib/sessionHindi";

/** One of the check's lines, in Hindi with the English kept small under it
 *  when the screen is set to Hindi and the line has one. */
export default function SpokenLine({ line, language, more }: { line: string; language: SessionLanguage; more?: Readonly<Record<string, string>> }) {
  const { text, lang, english } = spoken(line, language, more);
  if (!english) return <>{text}</>;
  return (
    <>
      <span lang={lang} className="block">
        {text}
      </span>
      <span className="mt-[0.35em] block text-[max(0.45em,15px)] font-semibold leading-snug text-[#94a3b8]">{english}</span>
    </>
  );
}
