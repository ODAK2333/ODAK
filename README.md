# ODAK — gerçek zamanlı anonim oda uygulaması

Bu paket Next.js + Supabase tabanlı başlangıç projesidir. Anonim Supabase Auth oturumu açar; odalar herkese açıktır, mesajlar Supabase Realtime ile diğer katılımcılara iletilir. PWA manifesti ve service worker sayesinde desteklenen telefonlarda ana ekrana eklenebilir.

## 1. Supabase kurulumu
1. https://supabase.com üzerinden proje oluşturun.
2. Project Settings → API bölümünden Project URL ve anon/publishable key değerlerini alın.
3. Supabase SQL Editor'de `supabase/schema.sql` dosyasının tamamını çalıştırın.
4. Authentication → Providers bölümünde Anonymous sign-ins özelliğini etkinleştirin.
5. Database → Replication/Realtime ayarlarında `messages` tablosunun Realtime yayınına dahil olduğunu doğrulayın.

## 2. Yerel çalıştırma
1. `.env.example` dosyasını `.env.local` olarak kopyalayın ve Supabase değerlerini girin.
2. Node.js 20.9 veya üzeri kurulu olmalı.
3. Terminalde `npm install`, ardından `npm run dev` çalıştırın.
4. `http://localhost:3000` adresini açın.

## 3. Vercel'e yayınlama
1. Projeyi kendi GitHub hesabınıza yükleyin.
2. https://vercel.com → Add New → Project ile GitHub deposunu içe aktarın.
3. Environment Variables alanına `NEXT_PUBLIC_SUPABASE_URL` ve `NEXT_PUBLIC_SUPABASE_ANON_KEY` ekleyin.
4. Deploy'a basın. Yayınlanan HTTPS adresini X/Twitter gönderinizde paylaşabilirsiniz.

## 4. Admin yetkisi
Bu başlangıç sürümünde oda ekleme/yönetme SQL politikası, Supabase JWT `app_metadata.role = admin` claim'ine bağlıdır. Admin hesabı için:
- Supabase Authentication içinde kendi e-posta hesabınızı oluşturun.
- Güvenilir sunucu/CLI üzerinden kullanıcı `app_metadata` alanına `{"role":"admin"}` atayın. `app_metadata` kullanıcı tarafından değiştirilemez; bunu asla `user_metadata` içine koymayın.
- Oturum yenilendikten sonra admin token'ı bu role sahip olur.

Şimdilik oda yönetimi Supabase Dashboard → Table Editor → rooms üzerinden yapılabilir. İstemci tarafında admin paneli ve güvenli admin oturum akışı sonraki geliştirme adımıdır.

## 5. Telefon ana ekranına ekleme
- Android/Chrome: yayınlanan HTTPS adresini açın → ⋮ menüsü → “Ana ekrana ekle” veya “Uygulamayı yükle”.
- iPhone/Safari: Paylaş → “Ana Ekrana Ekle”.
Uygulama tarayıcı çerçevesi olmadan açılabilir. Bazı tarayıcılar yükleme seçeneğini farklı adlandırabilir.

## Güvenlik ve üretim öncesi işler
- Bu paket bir başlangıç sürümüdür; spam/rate limit, raporlama, engelleme, içerik moderasyonu, mesaj saklama politikası ve admin paneli henüz tamamlanmamıştır.
- Anonimlik rumuz düzeyindedir; Supabase güvenlik için anonim bir auth kullanıcı kimliği üretir. Kullanıcılara gerçek kimliklerinin hiçbir sistem tarafından bilinmediği sözü verilmemelidir.
- Anonim oturumlarda kötüye kullanım riskine karşı CAPTCHA, hız sınırı ve oda moderasyonu eklenmelidir.
- Admin/service-role anahtarını asla `NEXT_PUBLIC_` değişkeni olarak yayınlamayın.
