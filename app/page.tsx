3 "use client";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Room = {id:string; title:string; category:string; description:string|null; created_at:string};
type Message = {id:string; room_id:string; nickname:string; body:string; created_at:string};

export default function Home() {
  const [db] = useState(() => supabase());
  const [rooms,setRooms] = useState<Room[]>([]);
  const [room,setRoom] = useState<Room|null>(null);
  const [messages,setMessages] = useState<Message[]>([]);
  const [nickname,setNickname] = useState("");
  const [draft,setDraft] = useState("");
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState("Bağlanıyor…");
  const [category,setCategory] = useState("Tümü");

  useEffect(() => {
    let alive = true;
    (async()=>{
      const {data:{session}} = await db.auth.getSession();
      if (!session) await db.auth.signInAnonymously();
      if (!alive) return;
      const saved = localStorage.getItem("odak-nickname");
      setNickname(saved || `Misafir${Math.floor(100+Math.random()*900)}`);
      await loadRooms();
      setStatus("Çevrimiçi");
    })().catch(()=>setStatus("Bağlantı kurulamadı — Supabase ayarlarını kontrol et."));
    const channel = db.channel("public-room-list").on("postgres_changes",
      {event:"*",schema:"public",table:"rooms"},()=>loadRooms()).subscribe();
    return ()=>{alive=false;db.removeChannel(channel);};
  },[]);

  async function loadRooms(){
    const {data,error}=await db.from("rooms").select("*").eq("is_active",true).order("created_at",{ascending:false});
    if(error){setStatus(error.message);return;}
    setRooms(data||[]);
  }
  async function enter(r:Room){
    setRoom(r);
    const {data,error}=await db.from("messages").select("*").eq("room_id",r.id).order("created_at",{ascending:true}).limit(100);
    if(error){setStatus(error.message);return;}
    setMessages(data||[]);
  }
  useEffect(()=>{
    if(!room)return;
    const channel=db.channel(`room-${room.id}`).on("postgres_changes",
      {event:"INSERT",schema:"public",table:"messages",filter:`room_id=eq.${room.id}`},
      payload=>setMessages(prev=>prev.some(m=>m.id===payload.new.id)?prev:[...prev,payload.new as Message])
    ).subscribe();
    return ()=>{db.removeChannel(channel);};
  },[room?.id]);
  async function send(e:React.FormEvent){
    e.preventDefault(); if(!room||!draft.trim()||busy)return;
    setBusy(true);
    const nick=nickname.trim().slice(0,24)||"Misafir";
    localStorage.setItem("odak-nickname",nick);
    const { data: { user } } = await db.auth.getUser();
    if (!user) { setStatus("Anonim oturum açılamadı. Sayfayı yenileyin."); setBusy(false); return; }
    const { error } = await db.from("messages").insert({ room_id: room.id, user_id: user.id, nickname: nick, body: draft.trim().slice(0, 1000) });
    if(error)setStatus(error.message); else setDraft("");
    setBusy(false);
  }
  async function saveNickname(value:string){setNickname(value.slice(0,24));localStorage.setItem("odak-nickname",value.slice(0,24));}
  const categories=["Tümü","Tartışma","Oyun","Tanışma","Anket","İtiraf"];
  return <main className="shell">
    <header className="top"><a className="brand" href="/"> <b>O</b><span>ODAK<small>AYNI ANDA. AYNI SOHBETTE.</small></span></a><span className="online">● {status}</span></header>
    {!room ? <section>
      <div className="hero"><p className="eyebrow">DİJİTAL BULUŞMA NOKTAN</p><h1>Bugün hangi<br/><em>odak noktasındasın?</em></h1><p>Bir odaya katıl. Fikrini paylaş. Yarış. Yeni insanlarla tanış.</p></div>
      <div className="profile"><label>Rumuzun</label><input value={nickname} maxLength={24} onChange={e=>saveNickname(e.target.value)} placeholder="Bir rumuz seç"/></div>
      <nav className="filters">{categories.map(c=><button key={c} className={category===c?"selected":""} onClick={()=>setCategory(c)}>{c}</button>)}</nav>
      <div className="section-title"><h2>🔥 Aktif odalar</h2><span>{rooms.length} oda</span></div>
      <div className="rooms">{rooms.filter(r=>category==="Tümü"||r.category===category).map(r=><button className="room" key={r.id} onClick={()=>enter(r)}><span className="pill">{r.category}</span><h3>{r.title}</h3><p>{r.description}</p><strong>Odaya katıl →</strong></button>)}</div>
      {rooms.length===0&&<p className="empty">Henüz oda yok. Admin ilk odaları Supabase üzerinden oluşturabilir.</p>}
      <footer>ODAK · Anonim sosyal buluşma alanı</footer>
    </section>:<section className="chat">
      <button className="back" onClick={()=>setRoom(null)}>← Odalara dön</button>
      <div className="chathead"><span className="pill">{room.category}</span><h2>{room.title}</h2><p>{room.description}</p></div>
      <div className="messages">{messages.map(m=><article className="message" key={m.id}><b>{m.nickname}</b><p>{m.body}</p><time>{new Date(m.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})}</time></article>)}</div>
      <form className="composer" onSubmit={send}><input value={draft} onChange={e=>setDraft(e.target.value)} maxLength={1000} placeholder="Mesajını yaz…" /><button disabled={busy||!draft.trim()}>Gönder</button></form>
      <p className="hint">Anonim rumuzla katılıyorsun. Kişisel bilgilerini paylaşma.</p>
    </section>}
  </main>;
}
