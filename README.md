# Sapien AI

**IA local y privada para buscar en tus documentos en Windows.**  
Corre 100% en tu equipo, responde con fuentes citadas y no envía tus archivos a internet.

🌐 Landing oficial: [https://sapien-ia.github.io](https://sapien-ia.github.io)

---

## Qué es Sapien

Sapien es una aplicación de escritorio para Windows 10/11 que busca dentro de tus propios documentos (PDF con texto, DOCX, TXT y Markdown) y responde preguntas citando el archivo, la página y la sección exacta de donde salió la información.

No requiere cuenta, no usa la nube y después de la instalación inicial funciona sin conexión.

## Arquitectura: tres modelos locales, un solo flujo privado

Sapien encadena tres etapas en tu máquina:

1. **Portero** (`Qwen3 0.6B + LoRA`, GGUF `Q4_K_M`, salida JSON con gramática)  
   Lee la pregunta y el historial reciente y decide qué mensajes anteriores son relevantes para pasarle al redactor.
2. **Recuperador** (`MiniLM multilingüe`, FAISS/NumPy + `BM25` con fusión `RRF`)  
   Busca fragmentos en tus documentos combinando búsqueda semántica y búsqueda léxica. Usa la descripción temática de cada documento para priorizar fuentes.
3. **Redactor** (`Qwen2.5 1.5B Instruct`, GGUF `Q4_K_M`)  
   Recibe los fragmentos recuperados, el historial elegido y tu pregunta. Responde en streaming con citas `[1]`, `[2]` y resume documentos largos con un proceso `map-reduce`.

En equipos con RAM suficiente, MiniLM y el redactor quedan residentes para no recargarlos en cada turno.

## Requisitos

- **Sistema:** Windows 10/11 de 64 bits.
- **CPU:** compatible con AVX2 (no requiere GPU).
- **RAM:** ~3 GB libres (pico medido: 2,75 GB; recomendado: 4 GB).
- **Disco:** ~2,3 GB en total (instalador + modelos + datos).
- **Archivos:** PDF con texto seleccionable, DOCX, TXT y Markdown. (Los PDF escaneados no son compatibles todavía).
- **Instalación:** sin permisos de administrador.

## Instalación y uso

1. Descargá `Sapien-Setup.exe` desde la landing o la sección de Releases.
2. Ejecutalo. Se instala por usuario en `%LOCALAPPDATA%\Sapien` y descarga los modelos (`portero.gguf`, `redactor.gguf` y `embeddings/`, ~1,9 GB) desde Hugging Face verificando SHA-256. Solo necesita internet en este paso.
3. Abrí Sapien, agregá tus documentos en la pestaña **Contexto** con una descripción temática y hacé tu primera pregunta.
4. Tus documentos y conversaciones quedan en `Documentos\Sapien`. Después de instalar, todo funciona sin conexión.

### Aviso de SmartScreen (importante)

El instalador **no está firmado con un certificado comercial** (cuesta cientos de dólares al año y este es un proyecto gratuito hecho por un desarrollador independiente). Por eso Windows puede mostrar el cartel **"Windows protegió tu PC"**.

Es normal:
1. Hacé clic en **«Más información»**.
2. Después en **«Ejecutar de todos modos»**.

El hash **SHA-256** del instalador está publicado en la landing y en las notas de versión para que puedas verificar la integridad del archivo.

## Privacidad

- Tus documentos, preguntas, embeddings y respuestas se procesan y guardan en tu equipo.
- El modo offline no consulta servicios externos.
- **Métricas y anuncios (cuando estén activos):** solo se transmite información anónima y agregada por WiFi (aperturas, búsquedas por día, modo usado, horarios pico e impresiones de anuncios), nunca el contenido de tus documentos ni el texto de tus preguntas.

## Estado del proyecto y roadmap

- **Versión actual:** `v1.0.4`
- **En progreso:** métricas anónimas opt-in, contador de búsquedas diarias, mejoras de instalación y manejo de error para CPUs sin AVX2.
- **Próximamente:** anuncios contextuales laterales (sin interferir la respuesta, seleccionados localmente por embeddings) y exploración de conectores locales.
- **Fuera de foco por ahora:** no competimos con Ollama en runtime ni con asistentes de voz; el foco es búsqueda documental local con citas verificables.

## Quién lo hace

**Gaspar Corces**, 14 años, Salta, Argentina. Antes desarrolló **Mercurio**, una app de gestión para comercios que llegó a 780 usuarios. Sapien nace de una limitación real: sin presupuesto para servidores ni APIs en la nube, la única forma de ofrecer búsqueda con IA gratis y privada es que corra en la máquina del usuario.

## Feedback y contacto

- **Issues / Discussions:** abrí un issue en este repositorio con el error, tu versión de Windows y qué paso falló.
- **Instagram:** @gaspar-ctd
Si algo falla, escribime y lo arreglo.
