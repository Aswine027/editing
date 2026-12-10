# FrameFlow workspace

- This is a monorepo with Express/Mongoose in `server/` and React/Vite in `client/`.
- Preserve role-based access: admin, client, and editor.
- Keep project claiming atomic using `findOneAndUpdate` with status Open and no assigned editor.
- Use clear REST error responses and avoid exposing passwords.
- Run `npm run dev` for local development after installing dependencies and configuring `server/.env`.
