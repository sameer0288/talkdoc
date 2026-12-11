"use client";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthScreen } from "@/components/AuthScreen";
import { Workspace } from "@/components/Workspace";
import { api, post, type User } from "@/lib/api";

export default function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    api<User>("/auth/me")
      .then(setUser)
      .catch(() => setUser(null));
  }, []);

  if (user === undefined)
    return (
      <div className="grid h-dvh place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
      </div>
    );
  if (!user) return <AuthScreen onAuthed={setUser} />;
  return (
    <Workspace
      key={user.id}
      user={user}
      onLogout={async () => {
        await post("/auth/logout").catch(() => {});
        setUser(null);
      }}
    />
  );
}
