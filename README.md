# منصة المدرس — Teacher Platform (Arabic RTL PWA on Firebase)

Live app: https://ahmed0122n2030h.github.io/teacher-app/
Marketing demo: https://ahmed0122n2030h.github.io/teacher-demo/

## What it is
A working platform for private tutors and learning centres: courses and lessons, bookings with mock payment,
attendance, quiz grades, notes to parents, a student dashboard with a lesson player, and a parent report built from what the teacher entered.
Static site (no build step). Firebase Auth + Firestore are the backend. Installable PWA that opens offline (Firestore persistent cache + service worker).

## Firebase (project `teacher-platform-eg`, a dedicated project)
- All keys are in ONE file: `firebase-config.js`. Web config keys are public by design; security comes from `firestore.rules`.
- Auth: Email/Password and Anonymous (visitors booking a course). Firestore: `(default)` database, production mode with the rules in `firestore.rules`.
- Collections: users, courses (lessons inside), students (enrolments and progress inside), bookings, payments, attendance, grades, notes, meta.
- Demo accounts are created on first tap of "دخول تجريبي": teacher@demo.eg, student@demo.eg, parent@demo.eg (password in firebase-config.js). The teacher login seeds Egyptian demo data on first run.
- Reset demo data: teacher > الإعدادات > إعادة ضبط بيانات الديمو.

## Security rules summary
- Teacher (role in `users/{uid}`, only for emails listed in the rules) writes everything.
- Visitors/anonymous users can read courses and create only their own booking and payment.
- Student/parent accounts read only the records linked to their `studentId`; a student may update only their own lesson progress.
- Demo caveat: student/parent role and link are self-assigned at account creation. For real clients, replace that with an admin-created link or custom claims.

## Moving to another Firebase project
1. Create a project, enable Auth (Email/Password + Anonymous) and Firestore.
2. Paste the new web config into `firebase-config.js`.
3. Paste `firestore.rules` into Firestore > Rules and publish. Add the teacher email(s) in the `users` create rule.
