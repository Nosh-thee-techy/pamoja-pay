import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Help = "read" | "listen" | "sign";
export type Intent = "earn" | "pay" | "both";

export type Profile = {
  help: Help;
  intent: Intent;
  name: string;
  phone: string;
  hidden: boolean;
};

const KEY = "mshahara.profile";
const EMPTY: Profile = { help: "read", intent: "earn", name: "", phone: "", hidden: false };

const ProfileContext = createContext<{
  profile: Profile;
  setProfile: (next: Partial<Profile>) => void;
} | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setState] = useState<Profile>(() => {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    try {
      return { ...EMPTY, ...(JSON.parse(raw) as Profile) };
    } catch {
      return EMPTY;
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(profile));
  }, [profile]);
  return (
    <ProfileContext.Provider
      value={{
        profile,
        setProfile: (next) => setState((current) => ({ ...current, ...next })),
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile() {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("Profile missing");
  return value;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
