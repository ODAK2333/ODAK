
"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

type Message = {
  id: string;
  room_id: string;
  nickname: string;
  body: string;
  created_at: string;
};

type Room = {
  id: string;
  title: string;
};

export default function AdminPage() {
  const [db] = useState(() => supabase());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const loadMessages = useCallback(async () => {
    const { data, error } = await db
      .from("messages")
      .select("id, room_id, nickname, body, created_at")
      .order("created_at", { ascending: false })
      .limit(300);

    if (error) {
      setStatus("Mesajlar yüklenemedi: " + error.message);
      return;
    }

    setMessages(data ?? []);
  }, [db]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus("Giriş kontrol ediliyor...");

    try {
      const { data, error } = await db.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) throw error;

      if (data.user?.app_metadata?.role !== "admin") {
        await db.auth.signOut();
        throw new Error("Bu hesap yönetici yetkisine sahip değil.");
      }

      setIsAdmin(true);
      setPassword("");
      setStatus("Yönetici girişi başarılı.");

      const { data: roomData, error: roomError } = await db
        .from("rooms")
        .select("id, title");

      if (roomError) throw roomError;

      setRooms(roomData ?? []);
      await loadMessages();
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Giriş başarısız."
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteMessage(id: string) {
    if (!window.confirm("Bu mesajı kalıcı olarak silmek istiyor musun?")) {
      return;
    }

    setBusy(true);

    const { error } = await db
      .from("messages")
      .delete()
      .eq("id", id);

    if (error) {
      setStatus("Mesaj silinemedi: " + error.message);
    } else {
      setMessages((previous) =>
        previous.filter((message) => message.id !== id)
      );
      setStatus("Mesaj silindi.");
    }

    setBusy(false);
  }

  async function logout() {
    await db.auth.signOut();
    setIsAdmin(false);
    setMessages([]);
    setRooms([]);
    setStatus("Yönetici oturumu kapatıldı.");
  }

  useEffect(() => {
    if (!isAdmin) return;

    const channel = db
      .channel("admin-message-updates")
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages" },
        (payload) => {
          const deletedId = payload.old.id;

          if (deletedId) {
            setMessages((previous) =>
              previous.filter((message) => message.id !== deletedId)
            );
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        () => {
          void loadMessages();
        }
      )
      .subscribe();

    return () => {
      void db.removeChannel(channel);
    };
  }, [db, isAdmin, loadMessages]);

  const roomTitle = (id: string) =>
    rooms.find((room) => room.id === id)?.title ?? "Bilinmeyen oda";

  return (
    <main className="shell">
      <header className="top">
        <a className="brand" href="/">
          <b>O</b>
          <span>
            ODAK
            <small>YÖNETİCİ PANELİ</small>
          </span>
        </a>
        {isAdmin && (
          <button className="back" onClick={logout}>
            Çıkış yap
          </button>
        )}
      </header>

      {!isAdmin ? (
        <section style={{ maxWidth: 440, margin: "70px auto" }}>
          <h1>Yönetici girişi</h1>
          <p style={{ color: "#91a0bb" }}>
            Bu alan yalnızca yetkili yöneticiler içindir.
          </p>

          <form
            onSubmit={login}
            style={{ display: "grid", gap: 14, marginTop: 25 }}
          >
            <input
              type="email"
              required
              placeholder="E-posta adresi"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              style={{
                padding: 13,
                borderRadius: 9,
                border: "1px solid #33425c",
                background: "#111a2b",
                color: "white",
              }}
            />

            <input
              type="password"
              required
              placeholder="Şifre"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              style={{
                padding: 13,
                borderRadius: 9,
                border: "1px solid #33425c",
                background: "#111a2b",
                color: "white",
              }}
            />

            <button
              disabled={busy}
              style={{
                padding: 13,
                border: 0,
                borderRadius: 9,
                background: "#7565ed",
                color: "white",
                fontWeight: 700,
              }}
            >
              {busy ? "Kontrol ediliyor..." : "Giriş yap"}
            </button>
          </form>

          <p style={{ color: "#aebbd2", marginTop: 18 }}>{status}</p>
        </section>
      ) : (
        <section style={{ padding: "30px 0" }}>
          <h1>Mesaj yönetimi</h1>
          <p style={{ color: "#91a0bb" }}>
            Son 300 mesaj. İstemediğin mesajı silebilirsin.
          </p>

          <button className="back" onClick={() => void loadMessages()}>
            Listeyi yenile
          </button>

          <p style={{ color: "#a99aff" }}>{status}</p>
          <h2>{messages.length} mesaj</h2>

          {messages.map((message) => (
            <article
              key={message.id}
              style={{
                background: "#111a2b",
                border: "1px solid #26334b",
                borderRadius: 12,
                padding: 15,
                marginBottom: 12,
              }}
            >
              <strong style={{ color: "#c5baff" }}>
                {message.nickname}
              </strong>

              <p style={{ color: "#91a0bb", fontSize: 12 }}>
                {roomTitle(message.room_id)} ·{" "}
                {new Date(message.created_at).toLocaleString("tr-TR")}
              </p>

              <p style={{ overflowWrap: "anywhere" }}>{message.body}</p>

              <button
                disabled={busy}
                onClick={() => void deleteMessage(message.id)}
                style={{
                  background: "#a9364c",
                  color: "white",
                  border: 0,
                  borderRadius: 8,
                  padding: "9px 14px",
                }}
              >
                Mesajı sil
              </button>
            </article>
          ))}

          {messages.length === 0 && <p>Gösterilecek mesaj bulunamadı.</p>}
        </section>
      )}
    </main>
  );
}
