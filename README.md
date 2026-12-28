# Oqava va Sug‘orish Suv Ta’minoti

## Kompyuterda ishga tushirish

Node.js 22.18 yoki yangiroq kerak.

    npm install
    npm run dev

Sayt: http://localhost:3000. Sozlamalar uchun `.env.example` faylidan `.env` nusxa oling.

## Render.com ga joylash

1. Loyihani GitHub repozitoriysiga yuklang.
2. Render'da **New → Blueprint** ni bosib, repozitoriyni tanlang (`render.yaml` o‘qiladi).
3. So‘ralgan qiymatlarni kiriting:
   - `DASHBOARD_ADMIN_PASSWORD_HASH`: administrator paroli (login: `admin#suv`)
   - `TABLET_PASSWORD_HASH`: planshet paroli (login: `planshet#1`)
   - `TELEGRAM_BOT_TOKEN`, `VITE_GOOGLE_MAPS_API_KEY`: ixtiyoriy
4. Google orqali kirish uchun Firebase Console → Authentication → Settings → Authorized domains
   ro‘yxatiga `<nom>.onrender.com` manzilini qo‘shing.

## Telegram

Bot tokenini kiriting, Sozlamalar bo‘limida guruh Chat ID ni yozib, xabarnomalarni yoqing.
Fermer botga `/start` yuborsa, bot uning Chat ID raqamini aytadi; dispetcher uni fermer kartochkasiga yozadi.

Hozir `render.yaml` bepul sinov tarifiga sozlangan. Doimiy saqlash uchun pullik tarif, disk va `DATA_DIR` kerak;
bepul tarifda server qayta ishga tushganda xodim hisoblari va ma’lumotlar o‘chadi.
