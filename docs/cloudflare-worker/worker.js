/**
 * Cloudflare Worker: Proxy seguro para Apuntamelo (Liga Brave)
 * Sporting Saladar
 *
 * Características:
 * - Whitelist estricta: solo permite peticiones hacia https://apuntamelo.com
 * - Autenticación por Bearer token (opcional vía variable de entorno PROXY_SECRET)
 * - Evita bloqueos de Cloudflare WAF al ejecutar dentro de la propia red de Cloudflare
 * - Añade cabeceras CORS
 */

export default {
  async fetch(request, env) {
    // 1. Manejo de preflight CORS (OPTIONS)
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    if (request.method !== 'GET') {
      return new Response(JSON.stringify({ error: 'Método no permitido. Solo GET.' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 2. Verificación de autenticación (si PROXY_SECRET está configurado en las variables del Worker)
    if (env.PROXY_SECRET) {
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token !== env.PROXY_SECRET) {
        return new Response(JSON.stringify({ error: 'No autorizado. Token inválido.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 3. Obtener y validar el parámetro 'url'
    const requestUrl = new URL(request.url);
    const targetUrlStr = requestUrl.searchParams.get('url');

    if (!targetUrlStr) {
      return new Response(JSON.stringify({ error: 'Falta el parámetro url en la consulta (?url=...)' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    let targetUrl;
    try {
      targetUrl = new URL(targetUrlStr);
    } catch {
      return new Response(JSON.stringify({ error: 'URL inválida.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 4. Whitelist estricta: Solo permitir peticiones a apuntamelo.com
    if (targetUrl.hostname !== 'apuntamelo.com' && !targetUrl.hostname.endsWith('.apuntamelo.com')) {
      return new Response(JSON.stringify({ error: 'Host no permitido. Solo apuntamelo.com está autorizado.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 5. Realizar la petición a apuntamelo.com desde la red interna de Cloudflare
    try {
      const response = await fetch(targetUrl.toString(), {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'Accept-Language': 'es-ES,es;q=0.9',
          'X-Requested-With': 'XMLHttpRequest',
          'Referer': 'https://apuntamelo.com/',
        },
      });

      const responseBody = await response.text();

      return new Response(responseBody, {
        status: response.status,
        headers: {
          'Content-Type': response.headers.get('Content-Type') || 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Error al contactar con Apuntamelo', details: err.message }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  },
};
