
"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../lib/supabase";

type Room = {
  id: string;
  title: string;
  category: string;
  description: string | null;
  created_at: string;
};

type Message = {
  id: string;
  room_id: string;
  nickname: string;
  body: string;
  created_at: string;
};

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Bilinmeyen bir hata oluştu.";
}

export default function Home() {
  const [db] = useState(() => supabase());
  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [nickname, setNickname] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Bağlanıyor…");
  const [category, setCategory] = useState("Tümü");

  const categories = ["Tümü", "Tartışma", "Oyun", "Tanışma", "Anket", "İtiraf"];

  const loadRooms = useCallback(async () => {
    const { data, error } = await db
      .from("rooms")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false });

    if (error) {
      setStatus(`Oda listesi yüklenemedi: ${error.message}`);
      return false;
    }

    setRooms(data ?? []);
    return true;
  }, [db]);

  // Anonim oturum ve ilk oda yüklemesi
  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await db.auth.getSession();

        if (sessionError) throw sessionError;

        if (!session) {
          const { error: signInError } = await db.auth.signInAnonymously();
          if (signInError) throw signInError;
        }

        const {
          data: { user },
          error: userError,
        } = await db.auth.getUser();

        if (userError) throw userError;
        if (!user) throw new Error("Anonim kullanıcı oturumu oluşturulamadı.");

        if (!active) return;

        const savedNickname = localStorage.getItem("odak-nickname");
        setNickname(
          savedNickname || `Misafir${Math.floor(100 + Math.random() * 900)}`
        );

        const loaded = await loadRooms();

        if (active && loaded) {
          setStatus("Çevrimiçi");
        }
      } catch (error) {
        if (active) {
          setStatus(`Bağlantı hatası: ${errorText(error)}`);
        }
      }
    }

    initialize();

    return () => {
      active = false;
    };
  }, [db, loadRooms]);

  // Oda listesinin gerçek zamanlı güncellenmesi
  useEffect(() => {
    const channel = db
      .channel("public-room-list")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms" },
        () => {
          void loadRooms();
        }
      )
      .subscribe((channelStatus) => {
        if (
          channelStatus === "CHANNEL_ERROR" ||
          channelStatus === "TIMED_OUT"
        ) {
          setStatus("Oda güncelleme bağlantısında sorun var.");
        }
      });

    return () => {
      void db.removeChannel(channel);
    };
  }, [db, loadRooms]);

  // Odaya giriş: yalnızca son 24 saatin mesajları
  async function enter(selectedRoom: Room) {
    setRoom(selectedRoom);
    setMessages([]);
    setStatus("Sohbete bağlanıyor…");

    const since = new Date(
      Date.now() - 24 * 60 * 60 * 1000
    ).toISOString();

    const { data, error } = await db
      .from("messages")
      .select("*")
      .eq("room_id", selectedRoom.id)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      setStatus(`Mesajlar yüklenemedi: ${error.message}`);
      setRoom(null);
      return;
    }

    setMessages((previous) => {
      const history = [...(data ?? [])].reverse();
      const liveMessages = previous.filter(
        (message) => message.room_id === selectedRoom.id
      );

      const combined = [...history, ...liveMessages];
      const unique = new Map(combined.map((message) => [message.id, message]));

      return [...unique.values()]
        .filter(
          (message) =>
            new Date(message.created_at).getTime() >= Date.now() - 86400000
        )
        .sort(
          (a, b) =>
            new Date(a.created_at).getTime() -
            new Date(b.created_at).getTime()
        );
    });
  }

  // Yeni mesajları ve silinen mesajları canlı takip et
  useEffect(() => {
    if (!room) return;

    const channel = db
      .channel(`room-${room.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `room_id=eq.${room.id}`,
        },
        (payload) => {
          const newMessage = payload.new as Message;

          setMessages((previous) => {
            if (previous.some((message) => message.id === newMessage.id)) {
              return previous;
            }

            if (
              new Date(newMessage.created_at).getTime() <
              Date.now() - 86400000
            ) {
              return previous;
            }

            return [...previous, newMessage];
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          const deletedId = payload.old.id;

          if (deletedId) {
            setMessages((previous) =>
              previous.filter((message) => message.id !== deletedId)
            );
          }
        }
      )
      .subscribe((channelStatus) => {
        if (channelStatus === "SUBSCRIBED") {
          setStatus("Çevrimiçi");
        } else if (
          channelStatus === "CHANNEL_ERROR" ||
          channelStatus === "TIMED_OUT"
        ) {
          setStatus("Sohbet bağlantısında sorun var.");
        }
      });

    return () => {
      void db.removeChannel(channel);
    };
  }, [db, room?.id]);

  // Mesaj gönderme
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const body = draft.trim().slice(0, 1000);

    if (!room || !body || busy) return;

    setBusy(true);

    try {
      const nick = nickname.trim().slice(0, 24) || "Misafir";
      localStorage.setItem("odak-nickname", nick);

      let {
        data: { user },
        error: userError,
      } = await db.auth.getUser();

      if (userError) throw userError;

      if (!user) {
        const { error: signInError } = await db.auth.signInAnonymously();
        if (signInError) throw signInError;

        const result = await db.auth.getUser();
        user = result.data.user;
        if (result.error) throw result.error;
      }

      if (!user) {
        throw new Error("Kullanıcı oturumu bulunamadı. Sayfayı yenileyin.");
      }

      const { error } = await db.from("messages").insert({
        room_id: room.id,
        user_id: user.id,
        nickname: nick,
        body,
      });

      if (error) throw error;

      setDraft("");
    } catch (error) {
      setStatus(`Mesaj gönderilemedi: ${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function saveNickname(value: string) {
    const cleanValue = value.slice(0, 24);
    setNickname(cleanValue);
    localStorage.setItem("odak-nickname", cleanValue);
  }

  const filteredRooms = rooms.filter(
    (item) => category === "Tümü" || item.category === category
  );

  return (
    <main className="shell">
      <header className="top">
        <a className="brand" href="/">
          <b>O</b>
          <span>
            ODAK
            <small>AYNI ANDA. AYNI SOHBETTE.</small>
          </span>
        </a>
        <span className="online">● {status}</span>
      </header>

      {!room ? (
        <section>
          <div className="hero">
            <p className="eyebrow">DİJİTAL BULUŞMA NOKTAN</p>
            <h1>
              Bugün hangi
              <br />
              <em>odak noktasındasın?</em>
            </h1>
            <p>Bir odaya katıl. Fikrini paylaş. Yarış. Yeni insanlarla tanış.</p>
          </div>

          <div className="profile">
            <label>Rumuzun</label>
            <input
              value={nickname}
              maxLength={24}
              onChange={(event) => saveNickname(event.target.value)}
              placeholder="Bir rumuz seç"
            />
          </div>

          <nav className="filters">
            {categories.map((item) => (
              <button
                key={item}
                className={category === item ? "selected" : ""}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </nav>

          <div className="section-title">
            <h2>🔥 Aktif odalar</h2>
            <span>{filteredRooms.length} oda</span>
          </div>

          <div className="rooms">
            {filteredRooms.map((item) => (
              <button
                className="room"
                key={item.id}
                onClick={() => enter(item)}
              >
                <span className="pill">{item.category}</span>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                <strong>Odaya katıl →</strong>
              </button>
            ))}
          </div>

          {filteredRooms.length === 0 && (
            <p className="empty">
              {rooms.length === 0
                ? "Henüz oda yok. İlk odalar Supabase üzerinden oluşturulabilir."
                : "Bu kategoride henüz aktif oda bulunmuyor."}
            </p>
          )}

          <footer>ODAK · Anonim sosyal buluşma alanı</footer>
        </section>
      ) : (
        <section className="chat">
          <button
            className="back"
            onClick={() => {
              setRoom(null);
              setMessages([]);
              setDraft("");
            }}
          >
            ← Odalara dön
          </button>

          <div className="chathead">
            <span className="pill">{room.category}</span>
            <h2>{room.title}</h2>
            <p>{room.description}</p>
          </div>

          <div className="messages">
            {messages.map((message) => (
              <article className="message" key={message.id}>
                <b>{message.nickname}</b>
                <p>{message.body}</p>
                <time>
                  {new Date(message.created_at).toLocaleTimeString("tr-TR", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </article>
            ))}
          </div>

          <form className="composer" onSubmit={send}>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={1000}
              placeholder="Mesajını yaz…"
            />
            <button disabled={busy || !draft.trim()}>Gönder</button>
          </form>

          <p className="hint">
            Anonim rumuzla katılıyorsun. Kişisel bilgilerini paylaşma.
          </p>
        </section>
      )}
    </main>
  );
}
