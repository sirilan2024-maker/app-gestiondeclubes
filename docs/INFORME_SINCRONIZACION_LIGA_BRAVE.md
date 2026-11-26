# Informe de Auditoría Técnica: Sincronización y Directo de Liga Brave

**Club**: Sporting Saladar  
**Fecha de auditoría**: 26 de Noviembre de 2026  
**Módulos analizados**: Liga Brave (Apúntamelo), Planificador Post-Partido (QStash), Partidos en Directo (`/live`), Cron de GitHub Actions y Conectividad Cloudflare.

---

## 1. Resumen Ejecutivo

> [!NOTE]
> **Conclusión directa**: Toda la lógica funcional que diseñaste para **sincronizar al iniciar, al descanso y al finalizar (para no quemar cuota)**, así como la **actualización en directo de goles, actas y alineaciones**, **SÍ ESTÁ PROGRAMADA E IMPLEMENTADA EN EL CÓDIGO**.
> 
> Sin embargo, **estaba inoperativa en producción** debido a una desconexión en el canal de ejecución: las funciones de Vercel eran bloqueadas por el firewall anti-bot de Cloudflare de `apuntamelo.com` y los disparos automáticos hacia GitHub Actions no se llegaban a emitir por falta de credenciales y programación en la raíz.

---

## 2. Mapa de Arquitectura: Cómo fue diseñado el sistema

El sistema fue concebido con tres capas interconectadas para evitar consultas continuas y ahorrar consumo de cuota:

```mermaid
flowchart TD
    subgraph A["1. Planificación (Ahorro de Cuota)"]
        Cron["Cron o Sincronización"] --> Sched["scheduleUpcomingMatchesPostSync()"]
        Sched -->|Cálculo de minutos exactos| QS["Upstash QStash"]
    end

    subgraph B["2. Disparos Programados"]
        QS -->|Minuto 0| W1["Webhook /api/ffcv/post-match (Start: En Curso)"]
        QS -->|Descanso| W2["Webhook /api/ffcv/post-match (Half: Goles 1T)"]
        QS -->|+10 min post-final| W3["Webhook /api/ffcv/post-match (Fin preliminar)"]
        QS -->|+45 min post-final| W4["Webhook /api/ffcv/post-match (Acta cerrada)"]
    end

    subgraph C["3. Modo Directo en Vivo (/live)"]
        User["Familia / Entrenador entra a /live"] --> CheckLive["syncApuntameloLiveMatchesIfNeeded()"]
        CheckLive -->|Cooldown de 8s| DB["Base de Datos: partidos y match_events"]
        DB -->|Supabase Realtime WebSocket| UI["LiveMatchPanel (Marcador, Goles y Táctica)"]
    end

    W1 --> CheckLive
    W2 --> CheckLive
    W3 --> CheckLive
    W4 --> CheckLive
```

---

## 3. Estado de Cada Funcionalidad en el Código

### A. Sincronización al Inicio y al Finalizar (Ahorro de Cuota)
* **Archivo responsable**: `src/lib/ffcv/post-match-scheduler.ts`
* **Estado en código**: **100% Implementado**.
* **Cómo funciona**:
  Para cada partido de Liga Brave dentro de los próximos 7 días, calcula la duración reglamentaria según la categoría (`getOfficialMatchDuration`) y programa 4 disparos exactos en QStash:
  1. `attempt: 'start'`: En el minuto 0 (`startMs`) ➔ Cambia el estado a `En Curso`.
  2. `attempt: 'half'`: En el descanso (`startMs + 1ª mitad + 5 min`) ➔ Descarga los goles de la primera parte.
  3. `attempt: 1`: 10 minutos tras el pitido final ➔ Cierra el partido y captura el resultado final provisional.
  4. `attempt: 2`: 45 minutos tras el final ➔ Captura el acta cerrada y validada con todos los goleadores, minutos y tarjetas.

### B. Partido en Directo (`/live`) con Datos de Apúntamelo
* **Archivos responsables**: 
  - `src/lib/apuntamelo/sync.ts` (`syncApuntameloLiveMatchesIfNeeded`)
  - `src/components/features/matches/LiveMatchPanel.tsx`
* **Estado en código**: **100% Implementado**.
* **Cómo funciona**:
  - Al abrir la página `/live`, se ejecuta una guardia temporal (`diffHours >= -2 && diffHours <= 14`) con un límite de frecuencia de **8 segundos** (`LIVE_POLL_COOLDOWN_MS = 8000`).
  - Si hay un partido en curso, consulta a Apúntamelo:
    - Estado de inicio (`mInfo.Inicio`) y validación (`mInfo.Validado`).
    - Marcador y lista de goles minuto a minuto (`Json_goles`).
    - Alineación titular, suplentes y cuerpo técnico (`Json_alineacion`).
    - Esquema y coordenadas tácticas sobre el campo (`assignTacticalCoordinatesForStarters`).
  - Guarda esta información estructurada en `partidos.coach_report.liga_brave_live` y crea registros en `match_events`.
  - La interfaz gráfica (`LiveMatchPanel.tsx`) está conectada por **Supabase Realtime**, de modo que cualquier cambio en la base de datos se refleja de inmediato en los teléfonos de las familias sin tener que refrescar la pantalla.

---

## 4. ¿Por qué NO funcionaba en Producción? (Diagnóstico de Bloqueos)

A pesar de que el código está escrito, existían tres barreras operativas que impedían su funcionamiento en los servidores en vivo:

```
[Vercel Serverless] ──(Petición HTTPS)──> [apuntamelo.com]
                                                 │
                                           ❌ BLOQUEO 403
                                      (Cloudflare WAF Anti-Bot)
```

1. **Bloqueo de Cloudflare WAF a los servidores de Vercel**:
   - `apuntamelo.com` no ofrece una API pública, sino una web protegida por el firewall anti-bot de Cloudflare.
   - Las peticiones que salen desde los servidores de Vercel en la nube son detectadas como tráfico de datacenter y **bloqueadas con código HTTP 403 o con una pantalla de verificación de Cloudflare**.
   - Por tanto, cuando `syncApuntameloLiveMatchesIfNeeded` se ejecutaba dentro de Vercel, la petición fallaba silenciosamente y no conseguía datos frescos.

2. **La llamada de QStash a GitHub Actions estaba cortada**:
   - Para saltarse Cloudflare, el sistema preveía que cuando llegara el webhook de QStash a `/api/ffcv/post-match`, la app llamara a la API de GitHub Actions (`triggerBraveGitHubWorkflow`) para que un runner de GitHub ejecutara un script de Python con `curl_cffi` (que emula a Chrome 120 y sí salta Cloudflare).
   - Sin embargo, en Vercel **no estaba configurado el secreto `GITHUB_ACTIONS_TOKEN`** con permisos para disparar workflows de GitHub, por lo que la API de GitHub devolvía error de autenticación.

3. **El Workflow de Fin de Semana estaba desactivado**:
   - En la raíz del repositorio (`.github/workflows/ffcv-sync-cron.yml`), la programación automática de los fines de semana estaba comentada con `#` para "no duplicar".
   - El archivo donde sí se había puesto el código completo estaba en `web-app/.github/workflows/`, pero **GitHub Actions ignora por completo los workflows que estén dentro de subcarpetas**.

---

## 5. Estado Actual Tras las Últimas Intervenciones (En Local)

| Componente | Estado Anterior | Estado Actual |
| :--- | :--- | :--- |
| **Datos en BD (Cadete B e Infantil B)** | Desfasados desde el 20/Nov (J6 sin resultado) | **Actualizados en BD**: J6 finalizada con resultados (5-2 y 1-4) y J7 con horarios exactos oficiales. |
| **Truncamiento de 1.000 filas PostgREST** | Bloqueaba partidos del Senior y otros grupos | **Resuelto localmente** en `src/lib/ffcv/sync.ts` con consultas paralelas por grupo. |
| **Workflow Principal de GitHub Actions** | Cron de fin de semana comentado y sin script de Apúntamelo | **Unificado localmente** en la raíz: activo sábados/domingos (08:00 a 20:00 UTC) con `curl_cffi` integrado (sin push a GitHub). |
| **Soporte para Proxy Cloudflare Worker** | No existía en el código | **Código preparado localmente** en `src/lib/apuntamelo/sync.ts` y script `worker.js` documentado en `docs/cloudflare-worker/`. |

---

## 6. Opciones para el Directo en Vivo (Sin Bloqueo de Cloudflare)

Para que los partidos en directo se actualicen minuto a minuto sin depender de esperas externas:

### Opción A (Recomendada): Cloudflare Worker Proxy
Desplegar el script gratuito que hemos dejado listo en `docs/cloudflare-worker/worker.js`.
* **Ventaja**: Vercel puede consultar Apúntamelo en directo cada 8 segundos durante el partido sin ser bloqueado nunca por Cloudflare, porque la petición se realiza desde dentro de la propia red de Cloudflare.
* **Coste**: 0 € (el plan gratuito de Cloudflare incluye 100.000 peticiones diarias).

### Opción B: Disparos de Precisión vía GitHub Actions
Configurar `GITHUB_ACTIONS_TOKEN` en las variables de entorno de Vercel para que QStash dispare el workflow de GitHub en el minuto 0, descanso, fin y +45m.
* **Ventaja**: No requiere crear ningún servicio adicional.
* **Limitación**: Las actualizaciones se realizan únicamente en esos 4 momentos clave (no hay refresco continuo cada 8 segundos durante el transcurso del partido).
