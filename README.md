# FrameFlow Video Editor Marketplace

A private full-stack marketplace for an editing agency to distribute overflow projects, collect final links, approve work, and manage manual payouts.

## Tech stack

- React + Vite frontend
- Node.js + Express REST API
- MongoDB + Mongoose
- JWT role-based authentication
- Multer local screenshot storage
- Nodemailer and provider-ready WhatsApp webhook
- node-cron monthly pay-slip job

## Setup

1. Install Node.js 20+ and MongoDB (or MongoDB Atlas).
2. Run `npm install --prefix server && npm install --prefix client && npm install`.
3. Copy `.env.example` to `server/.env` and set `MONGODB_URI`, `JWT_SECRET`, and optional integrations.
4. Run `npm run seed --prefix server`.
5. Run `npm run dev` from the project root.

Open `http://localhost:5173`.

## Demo accounts

All seeded accounts use `Password123!`:

- `admin@frameflow.test`
- `client@frameflow.test`
- `arun@frameflow.test`
- `priya@frameflow.test`

## API

Key endpoints include `/api/auth/login`, `/api/projects`, `/api/projects/:id/claim`, `/api/submissions`, `/api/wallet`, and `/api/admin/payments`.

## Screenshots and WhatsApp

Payment screenshots are stored in `server/uploads`. For production, replace local storage with cloud object storage.

Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASS` in `server/.env` to send email. Configure `WHATSAPP_PROVIDER_URL`, `WHATSAPP_AUTH_TOKEN`, and `WHATSAPP_FROM` for WhatsApp. Set the admin's email and country-code WhatsApp number in the **Admin details** page.

When an editor successfully claims a project, FrameFlow sends an email and WhatsApp message to every active admin. The message includes the project name, client, amount, deadline and editor contact details.

## Signup and email OTP

Editors can create their own account from the login screen. Signup sends a 6-digit verification code through Nodemailer; after verification they are signed in automatically and can later log in with their password.

Admin signup requires an invitation code. Set a private, hard-to-guess `ADMIN_SIGNUP_CODE` in `server/.env` and share it only with trusted admins. Admin passwords are hashed before storage. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, and `SMTP_PASS` in `server/.env` for editor email verification. For Gmail, use an App Password. OTP codes expire after 10 minutes and are stored only as SHA-256 hashes.

## Deployment

Build the frontend with `npm run build`. Deploy the Express app as a Node service and the Vite `dist` folder through a static host or as a proxy behind Express. Set environment variables in the host, use MongoDB Atlas, and configure HTTPS.
