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
   Ikkala parol ham majburiy: ularsiz server ishga tushmaydi.
   - `TELEGRAM_BOT_TOKEN`, `VITE_GOOGLE_MAPS_API_KEY`: ixtiyoriy
4. Google orqali kirish uchun Firebase Console → Authentication → Settings → Authorized domains
   ro‘yxatiga `<nom>.onrender.com` manzilini qo‘shing.

## Telegram

Bot tokenini kiriting, Sozlamalar bo‘limida guruh Chat ID ni yozib, xabarnomalarni yoqing.
Fermer botga `/start` yuborsa, bot uning Chat ID raqamini aytadi; dispetcher uni fermer kartochkasiga yozadi.

## Xodim va fermerlar ro‘yxati

**Xodimlar → Ro‘yxatni yuklash** tugmasi tayyorlangan ro‘yxat faylidan xodim, fermer va kanal boshliqlarini qo‘shadi hamda
hammaga login ochadi. Qayta yuklansa, faqat yetishmaganlari qo‘shiladi. Login va parollar shu yerdan Excel yoki Word faylda olinadi.
Tumanning xodimlari, kanal boshliqlari va ularga biriktirilgan fermerlar `server/registerData.ts` da ham yozilgan: server ularni o‘zi qo‘shadi
(har versiyada bir marta, keyin o‘chirilgani qaytmaydi). Ro‘yxatni o‘zgartirsangiz, `BUILT_IN_REGISTER_VERSION` ni bittaga oshiring.
Ro‘yxat faylida shaxsiy ma’lumot va parollar bor: uni repozitoriyga qo‘ymang.

## Zaxira nusxa

**Sozlamalar → Zaxira nusxa** bo‘limida administrator barcha ma’lumotni (rasm va xodim hisoblari bilan) bitta faylga
yuklab oladi va shu fayldan tiklaydi. Buni muntazam qiling. Server har kuni `DATA_DIR/backups` ga ham
nusxa yozadi (oxirgi 14 kun, rasmsiz); u faqat doimiy diskda saqlanib qoladi.

## Beta’dan haqiqiy ishga o‘tish

1. Render’da xizmat `0.5c-512mb` tarifida ekanini, `/var/data` diski ulanganini va `DATA_DIR=/var/data` turganini tekshiring.
2. Kuchli parollar qo‘ying, GitHub repozitoriysini yopiq qiling.
3. Sozlamalardan namuna ma’lumotlarni o‘chirib, haqiqiy fermerlarni kiriting.
4. Planshetni dalada internetsiz sinang: login, samolyot rejimi, ochish va yopish, so‘ng aloqani yoqib rasm va joyni tekshirish.

`render.yaml` pullik `0.5c-512mb` tarifi va 1 GB doimiy diskka sozlangan: ma’lumotlar deploy va qayta ishga tushishda saqlanadi.
Disksiz (bepul tarifda) server qayta ishga tushganda xodim hisoblari va ma’lumotlar o‘chadi.
