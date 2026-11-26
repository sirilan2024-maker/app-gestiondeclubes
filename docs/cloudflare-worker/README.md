# Cloudflare Worker Proxy para Apúntamelo (Liga Brave)

Este Worker gratuito actúa como puente transparente para permitir que la aplicación en Vercel consulte `apuntamelo.com` en directo sin sufrir bloqueos de Cloudflare WAF.

---

## 🚀 Despliegue en 2 minutos (Cloudflare Dashboard)

1. Inicia sesión en tu cuenta de [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. En el menú lateral, dirígete a **Workers & Pages** ➔ **Create application** ➔ **Create Worker**.
3. Ponle un nombre descriptivo (por ejemplo: `apuntamelo-proxy-saladar`).
4. Pulsa en **Deploy**.
5. Pulsa en **Edit code**, borra el código que viene por defecto y **pega el contenido de `worker.js`**.
6. Pulsa en **Save and Deploy**.

---

## 🔐 Configuración de Seguridad (Opcional pero Recomendada)

Para evitar que terceros usen tu Worker como proxy abierto:

1. Dentro de tu Worker en Cloudflare, ve a **Settings** ➔ **Variables and Secrets**.
2. Pulsa en **Add variable** / **Add secret**:
   * **Variable name**: `PROXY_SECRET`
   * **Value**: Una clave secreta alfanumérica aleatoria (ej: `saladar_proxy_sec_2026_xyz`).
3. Guarda los cambios.

---

## ⚙️ Conexión con la Aplicación (Vercel)

Una vez desplegado el Worker, obtendrás una URL similar a:
`https://apuntamelo-proxy-saladar.<tu-subdominio>.workers.dev`

Añade las siguientes variables de entorno en Vercel (y en tu archivo `.env.local` si quieres usarlo en local):

```env
APUNTAMELO_PROXY_URL=https://apuntamelo-proxy-saladar.<tu-subdominio>.workers.dev
APUNTAMELO_PROXY_SECRET=saladar_proxy_sec_2026_xyz
```

> **Nota**: Si no configuras `APUNTAMELO_PROXY_SECRET`, el Worker funcionará con la whitelist estricta a `apuntamelo.com`. Si no configuras `APUNTAMELO_PROXY_URL`, la aplicación continuará intentando la conexión directa como hasta ahora.
