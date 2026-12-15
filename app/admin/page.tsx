"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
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
  category: string;
  description: string | null;
  is_active: boolean;
  max_participants: number;
  created_at: string;
};

const categories = ["Tartışma", "Oyun", "Tanışma", "Anket", "İtiraf"];

export default function AdminPage() {
  const [db] = useState(() => supabase());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [tab, setTab] = useState<"messages" | "rooms">("messages");

  const [messages, setMessages] = useState<Message[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Tartışma");
  const [description, setDescription] = useState("");
  const [maxParticipants, setMaxParticipants] = useState("7");

  const loadRooms = useCallback(async () => {
    const { data, error } = await db
      .from("rooms")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setStatus("Odalar yüklenemedi: " + error.message);
      return;
    }

    setRooms(data ?? []);
  }, [db]);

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

  async function login(event: FormEvent<HTMLFormElement>) {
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

      await Promise.all([loadRooms(), loadMessages()]);
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Giriş başarısız."
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const cleanTitle = title.trim();

    if (!cleanTitle) {
      setStatus("Oda adı boş bırakılamaz.");
      return;
    }

    const participantLimit = Number(maxParticipants);

    if (!Number.isSafeInteger(participantLimit) || participantLimit < 1) {
      setStatus("Kapasite en az 1 olan tam sayı olmalıdır.");
      return;
    }

    setBusy(true);

    try {
      const values = {
        title: cleanTitle,
        category,
        description: description.trim() || null,
        max_participants: participantLimit,
      };

      const result = editingId
        ? await db
            .from("rooms")
            .update(values)
            .eq("id", editingId)
            .select("id")
        : await db
            .from("rooms")
            .insert({
              ...values,
              is_active: true,
            })
            .select("id");

      if (result.error) throw result.error;

      if (!result.data || result.data.length === 0) {
        throw new Error(
          "İşlem tamamlanmadı. Kayıt güncellenmedi veya oluşturulmadı."
        );
      }

      const wasEditing = Boolean(editingId);

      setTitle("");
      setCategory("Tartışma");
      setDescription("");
      setMaxParticipants("7");
      setEditingId(null);

      await loadRooms();
      setStatus(wasEditing ? "Oda güncellendi." : "Yeni oda oluşturuldu.");
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Oda kaydedilemedi."
      );
    } finally {
      setBusy(false);
    }
  }

  function editRoom(room: Room) {
    setEditingId(room.id);
    setTitle(room.title);
    setCategory(room.category);
    setDescription(room.description ?? "");
    setMaxParticipants(String(room.max_participants ?? 7));
    setStatus("Oda düzenleme modunda.");
  }

  function cancelEdit() {
    setEditingId(null);
    setTitle("");
    setCategory("Tartışma");
    setDescription("");
    setMaxParticipants("7");
  }

  async function toggleRoom(room: Room) {
    const action = room.is_active ? "kapatmak" : "yeniden açmak";

    if (!window.confirm(`"${room.title}" odasını ${action} istiyor musun?`)) {
      return;
    }

    setBusy(true);

    try {
      const { data, error } = await db
        .from("rooms")
        .update({ is_active: !room.is_active })
        .eq("id", room.id)
        .select("id");

      if (error) throw error;

      if (!data || data.length === 0) {
        throw new Error("Oda durumu değiştirilemedi.");
      }

      setStatus(room.is_active ? "Oda kapatıldı." : "Oda yeniden açıldı.");
      await loadRooms();
    } catch (error) {
      setStatus(
        "Oda durumu değiştirilemedi: " +
          (error instanceof Error ? error.message : "Bilinmeyen hata")
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteRoom(room: Room) {
    const confirmed = window.confirm(
      `"${room.title}" odasını kalıcı olarak silmek istiyor musun?\n\nBu işlem odadaki TÜM mesajları da silecek. Bu işlem geri alınamaz.`
    );

    if (!confirmed) return;

    setBusy(true);
    setStatus("Oda ve mesajları siliniyor...");

    try {
      const { error: messageError } = await db
        .from("messages")
        .delete()
        .eq("room_id", room.id)
        .select("id");

      if (messageError) throw messageError;

      const { data, error: roomError } = await db
        .from("rooms")
        .delete()
        .eq("id", room.id)
        .select("id");

      if (roomError) throw roomError;

      if (!data || data.length === 0) {
        throw new Error(
          "Mesajlar silindi ancak oda silinemedi. Oda silme yetkisini kontrol et."
        );
      }

      setRooms((previous) =>
        previous.filter((item) => item.id !== room.id)
      );

      setMessages((previous) =>
        previous.filter((message) => message.room_id !== room.id)
      );

      if (editingId === room.id) {
        cancelEdit();
      }

      setStatus(`"${room.title}" odası ve bütün mesajları silindi.`);
      await loadRooms();
      await loadMessages();
    } catch (error) {
      setStatus(
        "Oda silinemedi: " +
          (error instanceof Error ? error.message : "Bilinmeyen hata")
      );
      await Promise.all([loadRooms(), loadMessages()]);
    } finally {
      setBusy(false);
    }
  }

  async function deleteMessage(id: string) {
    if (!window.confirm("Bu mesajı kalıcı olarak silmek istiyor musun?")) {
      return;
    }

    setBusy(true);

    try {
      const { error } = await db
        .from("messages")
        .delete()
        .eq("id", id);

      if (error) throw error;

      setMessages((previous) =>
        previous.filter((message) => message.id !== id)
      );

      setStatus("Mesaj silindi.");
    } catch (error) {
      setStatus(
        "Mesaj silinemedi: " +
          (error instanceof Error ? error.message : "Bilinmeyen hata")
      );
    } finally {
      setBusy(false);
    }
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
      .channel("admin-updates")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms" },
        () => void loadRooms()
      )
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
        () => void loadMessages()
      )
      .subscribe();

    return () => {
      void db.removeChannel(channel);
    };
  }, [db, isAdmin, loadMessages, loadRooms]);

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
          <button className="back" onClick={() => void logout()}>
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
              style={fieldStyle}
            />

            <input
              type="password"
              required
              placeholder="Şifre"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              style={fieldStyle}
            />

            <button disabled={busy} style={primaryStyle}>
              {busy ? "Kontrol ediliyor..." : "Giriş yap"}
            </button>
          </form>

          <p>{status}</p>
        </section>
      ) : (
        <section style={{ padding: "30px 0" }}>
          <h1>ODAK Yönetim Merkezi</h1>
          <p style={{ color: "#91a0bb" }}>
            Odaları ve sohbet mesajlarını buradan yönetebilirsin.
          </p>

          <nav style={{ display: "flex", gap: 10, margin: "25px 0" }}>
            <button
              onClick={() => setTab("messages")}
              style={tabStyle(tab === "messages")}
            >
              Mesaj yönetimi
            </button>

            <button
              onClick={() => setTab("rooms")}
              style={tabStyle(tab === "rooms")}
            >
              Oda yönetimi
            </button>
          </nav>

          <p style={{ color: "#a99aff" }}>{status}</p>

          {tab === "messages" ? (
            <>
              <button className="back" onClick={() => void loadMessages()}>
                Mesajları yenile
              </button>

              <h2>{messages.length} mesaj</h2>

              {messages.map((message) => (
                <article key={message.id} style={cardStyle}>
                  <strong style={{ color: "#c5baff" }}>
                    {message.nickname}
                  </strong>

                  <p style={{ color: "#91a0bb", fontSize: 12 }}>
                    {roomTitle(message.room_id)} ·{" "}
                    {new Date(message.created_at).toLocaleString("tr-TR")}
                  </p>

                  <p style={{ overflowWrap: "anywhere" }}>
                    {message.body}
                  </p>

                  <button
                    disabled={busy}
                    onClick={() => void deleteMessage(message.id)}
                    style={dangerStyle}
                  >
                    Mesajı sil
                  </button>
                </article>
              ))}
            </>
          ) : (
            <>
              <h2>{rooms.length} oda</h2>

              <form
                onSubmit={saveRoom}
                style={{ ...cardStyle, display: "grid", gap: 12 }}
              >
                <h3>{editingId ? "Odayı düzenle" : "Yeni oda oluştur"}</h3>

                <input
                  required
                  maxLength={80}
                  placeholder="Oda adı"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  style={fieldStyle}
                />

                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  style={fieldStyle}
                >
                  {categories.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>

                <label style={{ display: "grid", gap: 7, color: "#aebbd2" }}>
                  Maksimum katılımcı sayısı
                  <input
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={maxParticipants}
                    onChange={(event) => setMaxParticipants(event.target.value)}
                    placeholder="Örn. 3, 10, 25"
                    style={fieldStyle}
                  />
                </label>

                <textarea
                  maxLength={300}
                  placeholder="Oda açıklaması"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  style={{ ...fieldStyle, resize: "vertical" }}
                />

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button disabled={busy} style={primaryStyle}>
                    {busy
                      ? "Kaydediliyor..."
                      : editingId
                        ? "Değişiklikleri kaydet"
                        : "Oda oluştur"}
                  </button>

                  {editingId && (
                    <button
                      type="button"
                      onClick={cancelEdit}
                      style={tabStyle(false)}
                    >
                      Vazgeç
                    </button>
                  )}
                </div>
              </form>

              {rooms.map((room) => (
                <article key={room.id} style={cardStyle}>
                  <span
                    style={{
                      color: room.is_active ? "#58d69a" : "#f0ad65",
                      fontSize: 13,
                    }}
                  >
                    {room.is_active ? "● Aktif" : "● Kapalı"}
                  </span>

                  <h3>{room.title}</h3>

                  <p style={{ color: "#aebbd2" }}>
                    {room.category}
                  </p>

                  <p>{room.description || "Açıklama yok."}</p>

                  <p style={{ color: "#aebbd2" }}>
                    Maksimum katılımcı: {room.max_participants ?? 7} kişi
                  </p>

                  <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
                    <button
                      disabled={busy}
                      onClick={() => editRoom(room)}
                      style={tabStyle(false)}
                    >
                      Düzenle
                    </button>

                    <button
                      disabled={busy}
                      onClick={() => void toggleRoom(room)}
                      style={room.is_active ? dangerStyle : primaryStyle}
                    >
                      {room.is_active ? "Odayı kapat" : "Yeniden aç"}
                    </button>

                    <button
                      disabled={busy || room.is_active}
                      onClick={() => void deleteRoom(room)}
                      style={dangerStyle}
                      title={
                        room.is_active
                          ? "Silmeden önce odayı kapatmalısın."
                          : "Odayı ve bütün mesajlarını sil."
                      }
                    >
                      Odayı sil
                    </button>
                  </div>

                  {room.is_active && (
                    <p style={{ color: "#f0ad65", fontSize: 12 }}>
                      Silmek için önce odayı kapat.
                    </p>
                  )}
                </article>
              ))}
            </>
          )}
        </section>
      )}
    </main>
  );
}

const fieldStyle = {
  width: "100%",
  padding: 13,
  borderRadius: 9,
  border: "1px solid #33425c",
  background: "#111a2b",
  color: "white",
};

const primaryStyle = {
  padding: "11px 15px",
  border: 0,
  borderRadius: 9,
  background: "#7565ed",
  color: "white",
  fontWeight: 700,
  cursor: "pointer",
};

const dangerStyle = {
  padding: "9px 14px",
  border: 0,
  borderRadius: 8,
  background: "#a9364c",
  color: "white",
  cursor: "pointer",
};

const cardStyle = {
  background: "#111a2b",
  border: "1px solid #26334b",
  borderRadius: 12,
  padding: 15,
  marginBottom: 12,
};

function tabStyle(selected: boolean) {
  return {
    padding: "11px 15px",
    border: "1px solid #33425c",
    borderRadius: 9,
    background: selected ? "#7565ed" : "#111a2b",
    color: "white",
    cursor: "pointer",
  };
}
