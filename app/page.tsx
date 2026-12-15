
"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabaseForDevice } from "../lib/supabase";

type Room = {
  id: string;
  title: string;
  category: string;
  description: string | null;
  created_at: string;
  max_participants: number;
};

type Message = {
  id: string;
  room_id: string;
  user_id?: string;
  nickname: string;
  body: string;
  created_at: string;
};

type RoomRead = {
  room_id: string;
  last_read_at: string;
};

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Bilinmeyen bir hata oluştu.";
}

export default function Home() {
  const [db] = useState(() => supabaseForDevice());
  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [nickname, setNickname] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Bağlanıyor…");
  const [category, setCategory] = useState("Tümü");
  const [userId, setUserId] = useState<string | null>(null);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [occupancy, setOccupancy] = useState<Record<string, number>>({});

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

  // Aktif odalardaki eş zamanlı katılımcı sayılarını yükle.
  const loadOccupancy = useCallback(async () => {
    const { data, error } = await db.rpc("get_room_occupancy");

    if (error) {
      setStatus(`Katılımcı sayıları yüklenemedi: ${error.message}`);
      return;
    }

    const counts: Record<string, number> = {};
    for (const item of data ?? []) {
      counts[item.room_id] = Number(item.participant_count) || 0;
    }
    setOccupancy(counts);
  }, [db]);

  // Okunmamış mesaj sayılarını veritabanından hesapla.
  const loadUnreadCounts = useCallback(async (currentUserId: string) => {
    const since = new Date(Date.now() - 86400000).toISOString();

    const [
      { data: recentMessages, error: messagesError },
      { data: reads, error: readsError },
    ] = await Promise.all([
      db
        .from("messages")
        .select("room_id, user_id, created_at")
        .gte("created_at", since),
      db
        .from("room_reads")
        .select("room_id, last_read_at")
        .eq("user_id", currentUserId),
    ]);

    if (messagesError) {
      setStatus(`Okunmamış mesajlar yüklenemedi: ${messagesError.message}`);
      return;
    }

    if (readsError) {
      setStatus(`Okuma kayıtları yüklenemedi: ${readsError.message}`);
      return;
    }

    const readMap = new Map(
      ((reads ?? []) as RoomRead[]).map((item) => [
        item.room_id,
        new Date(item.last_read_at).getTime(),
      ])
    );

    const counts: Record<string, number> = {};

    for (const message of recentMessages ?? []) {
      if (message.user_id === currentUserId) continue;

      const lastRead = readMap.get(message.room_id) ?? 0;
      const messageTime = new Date(message.created_at).getTime();

      if (messageTime > lastRead) {
        counts[message.room_id] = (counts[message.room_id] ?? 0) + 1;
      }
    }

    setUnreadCounts(counts);
  }, [db]);

  // Anonim oturum ve ilk yükleme
  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await db.auth.getSession();

        if (sessionError) throw sessionError;

        let currentUser = session?.user ?? null;

        if (!currentUser) {
          const { data, error } = await db.auth.signInAnonymously();
          if (error) throw error;
          currentUser = data.user;
        }

        if (!currentUser) {
          throw new Error("Anonim kullanıcı oturumu oluşturulamadı.");
        }

        if (!active) return;

        setUserId(currentUser.id);

        const savedNickname = localStorage.getItem("odak-nickname");
        setNickname(
          savedNickname || `Misafir${Math.floor(100 + Math.random() * 900)}`
        );

        const loaded = await loadRooms();

        if (!active) return;

        if (loaded) {
          await Promise.all([loadUnreadCounts(currentUser.id), loadOccupancy()]);
          if (active) setStatus("Oturum Hazır");
        }
      } catch (error) {
        if (active) setStatus(`Bağlantı hatası: ${errorText(error)}`);
      }
    }

    initialize();

    return () => {
      active = false;
    };
  }, [db, loadRooms, loadUnreadCounts, loadOccupancy]);

  // Oda listesini gerçek zamanlı takip et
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

  // Katılımcı sayılarını düzenli yenile.
  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadOccupancy();
    }, 10000);

    return () => window.clearInterval(timer);
  }, [loadOccupancy]);

  // Aktif odada kaldığımız sürece oturumu canlı tut.
  useEffect(() => {
    if (!room) return;

    const timer = window.setInterval(async () => {
      const { data, error } = await db.rpc("heartbeat_room", {
        p_room_id: room.id,
      });

      if (error) {
        setStatus(`Oda bağlantısı yenilenemedi: ${error.message}`);
      } else if (data === false) {
        setStatus("Oda oturumun sona ermiş olabilir. Odalara dönüp yeniden katıl.");
      }

      void loadOccupancy();
    }, 25000);

    return () => window.clearInterval(timer);
  }, [db, room?.id, loadOccupancy]);

  // Oda girişinde okuma zamanını kaydet
  async function markRoomAsRead(selectedRoom: Room) {
    if (!userId) return;

    const readTime = new Date().toISOString();

    const { error } = await db.from("room_reads").upsert(
      {
        user_id: userId,
        room_id: selectedRoom.id,
        last_read_at: readTime,
      },
      { onConflict: "user_id,room_id" }
    );

    if (error) {
      setStatus(`Okuma kaydı yapılamadı: ${error.message}`);
      return;
    }

    setUnreadCounts((previous) => ({
      ...previous,
      [selectedRoom.id]: 0,
    }));
  }

  // Odaya giriş
  async function enter(selectedRoom: Room) {
    if (!userId) {
      setStatus("Kullanıcı oturumu hazırlanıyor. Biraz sonra tekrar deneyin.");
      return;
    }

    setStatus("Odaya giriş kontrol ediliyor…");

    const { data: joinData, error: joinError } = await db.rpc("join_room", {
      p_room_id: selectedRoom.id,
    });

    if (joinError) {
      setStatus(`Odaya katılma kontrolü başarısız: ${joinError.message}`);
      return;
    }

    const joinResult = Array.isArray(joinData) ? joinData[0] : joinData;

    if (!joinResult?.success) {
      setStatus(joinResult?.message || "Bu odaya şu anda katılamazsınız.");
      setOccupancy((previous) => ({
        ...previous,
        [selectedRoom.id]: Number(joinResult?.participant_count) || 0,
      }));
      return;
    }

    setOccupancy((previous) => ({
      ...previous,
      [selectedRoom.id]: Number(joinResult.participant_count) || 0,
    }));
    setRoom(selectedRoom);
    setMessages([]);
    setStatus("Sohbete bağlanıyor…");

    const since = new Date(Date.now() - 86400000).toISOString();

    const { data, error } = await db
      .from("messages")
      .select("*")
      .eq("room_id", selectedRoom.id)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      await db.rpc("leave_room", { p_room_id: selectedRoom.id });
      setRoom(null);
      setStatus(`Mesajlar yüklenemedi: ${error.message}`);
      void loadOccupancy();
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

    await markRoomAsRead(selectedRoom);
  }

  // Mesajları ve diğer odaların okunmamış sayılarını canlı takip et
  useEffect(() => {
    if (!userId) return;

    const channel = db
      .channel("odak-all-messages")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (payload) => {
          const newMessage = payload.new as Message;
          console.log("ODAK YENİ MESAJ ALDI:", newMessage);

          if (newMessage.user_id === userId) return;

          if (room?.id === newMessage.room_id) {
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
          } else {
            setUnreadCounts((previous) => ({
              ...previous,
              [newMessage.room_id]:
                (previous[newMessage.room_id] ?? 0) + 1,
            }));
          }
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
          const deletedRoomId = payload.old.room_id;

          if (deletedId && room?.id === deletedRoomId) {
            setMessages((previous) =>
              previous.filter((message) => message.id !== deletedId)
            );
          }

          if (deletedRoomId) {
            void loadUnreadCounts(userId);
          }
        }
      )
.subscribe((channelStatus) => {
  console.log("ODAK MESAJ BAĞLANTI DURUMU:", channelStatus);

  if (channelStatus === "SUBSCRIBED") {
    setStatus("Mesaj bağlantısı aktif");
  } else if (
    channelStatus === "CHANNEL_ERROR" ||
    channelStatus === "TIMED_OUT"
  ) {
    setStatus(`Mesaj bağlantı hatası: ${channelStatus}`);
  } else {
    setStatus(`Mesaj bağlantısı: ${channelStatus}`);
  }
});

    return () => {
      void db.removeChannel(channel);
    };
  }, [db, userId, room?.id, loadUnreadCounts]);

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

const { data: insertedMessage, error } = await db
  .from("messages")
  .insert({
    room_id: room.id,
    user_id: user.id,
    nickname: nick,
    body,
  })
  .select("*")
  .single();

if (error) throw error;

setMessages((previous) => {
  if (previous.some((message) => message.id === insertedMessage.id)) {
    return previous;
  }

  return [...previous, insertedMessage].sort(
    (a, b) =>
      new Date(a.created_at).getTime() -
      new Date(b.created_at).getTime()
  );
});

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
            {filteredRooms.map((item) => {
              const unread = unreadCounts[item.id] ?? 0;

              return (
                <button
                  className="room"
                  key={item.id}
                  onClick={() => enter(item)}
                >
                  <span className="pill">{item.category}</span>

                  {unread > 0 && (
                    <span className="unread-badge">
                      {unread > 99 ? "99+" : unread} okunmamış
                    </span>
                  )}

                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <p className="room-occupancy">
                    {occupancy[item.id] ?? 0} / {item.max_participants} kişi
                  </p>
                  <strong>Odaya katıl →</strong>
                </button>
              );
            })}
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
            onClick={async () => {
              const leavingRoomId = room.id;
              setRoom(null);
              setMessages([]);
              setDraft("");
              const { error } = await db.rpc("leave_room", {
                p_room_id: leavingRoomId,
              });
              if (error) {
                setStatus(`Odadan çıkış kaydedilemedi: ${error.message}`);
              }
              void loadOccupancy();
            }}
          >
            ← Odalara dön
          </button>

          <div className="chathead">
            <span className="pill">{room.category}</span>
            <h2>{room.title}</h2>
            <p>{room.description}</p>
            <p className="room-occupancy">
              {occupancy[room.id] ?? 1} / {room.max_participants} kişi
            </p>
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
