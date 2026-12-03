# בוט וואטסאפ להזמנות (גרסה ראשונית)

## מה יש כאן
- `menu.json` – המוצרים, האפשרויות והכמויות (כאן מכניסים את התפריט האמיתי)
- `flow.js` – מנוע השיחה (כפתורים, רשימות, עגלה, אישור הזמנה)
- `whatsapp.js` – שליחת הודעות דרך WhatsApp Cloud API
- `server.js` – ה-webhook, שמירה ב-MongoDB, ודף ההזמנות לקצב
- `test-flow.js` – בדיקה שהזרימה עובדת בלי וואטסאפ אמיתי

## הרצה
1. `npm install`
2. `npm test` (אמור להדפיס OK)
3. העתק `.env.example` ל-`.env` ומלא את הערכים
4. `npm start`

## חיבור ל-Meta
1. developers.facebook.com → My Apps → Create App (Business) → הוסף WhatsApp.
2. ב-API Setup תקבל מספר בדיקה, `Phone number ID` וטוקן זמני. הוסף את הטלפון שלך כנמען.
3. פרוס את השרת (Render, כמו האתר) כ-Web Service.
4. ב-Meta: WhatsApp → Configuration → Webhook:
   - Callback URL: `https://YOUR-SITE.onrender.com/webhook`
   - Verify token: הערך של `VERIFY_TOKEN`
   - הרשם לשדה `messages`.
5. שלח "היי" מהטלפון למספר הבדיקה.

## ההזמנות
`/admin/orders?key=ADMIN_KEY` – רשימת הזמנות ופניות "דברו איתי".

## חשוב לדעת
- ה-webhook חייב להיות זמין כל הזמן. השתמש ב-cron-job כל 10 דקות על `/health` או בתוכנית בתשלום.
- הטוקן הזמני של Meta פג אחרי כמה שעות. לשימוש אמיתי צריך טוקן קבוע (System User).
- בגרסה הזו רשימת מוצרים מוגבלת ל-10 (מגבלה של וואטסאפ). אחר כך אפשר להוסיף קטגוריות.
- שיחה שלא נגעו בה 6 שעות מתחילה מחדש.
