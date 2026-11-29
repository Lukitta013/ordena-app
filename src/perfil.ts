// Perfil do usuário (nome, e-mail e foto) salvo no aparelho; preenchido no login/cadastro e editável em Ajustes
export type Profile = { name: string; email: string };
const KEY = "ordena-perfil";

export function loadProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "") as Profile;
    if (p && typeof p.name === "string") return p;
  } catch { /* sem perfil salvo */ }
  return { name: "", email: "" };
}
export const saveProfile = (p: Profile) => localStorage.setItem(KEY, JSON.stringify(p));
// Login guarda o e-mail; cadastro guarda nome e e-mail
export const rememberLogin = (patch: Partial<Profile>) => saveProfile({ ...loadProfile(), ...patch });
export const initialOf = (p: Profile) => (p.name.trim() || p.email.trim() || "?")[0].toUpperCase();
