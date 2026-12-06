# RAG Scholar

I built RAG Scholar as a study workspace for students. Each class has its own reading list and conversations. A student can return to a question, open the passage behind an answer and check it against the original. The web and SwiftUI apps share private classes, files and chat history through Firebase.

[Open the study workspace](https://ragscholar.nikolaitennant.com/) · [Try the document reader without an account](https://ragscholar.nikolaitennant.com/reader) · [Watch the iPhone walkthrough](https://ragscholar.nikolaitennant.com/study/ios-study-demo.mp4)

[![The web workspace with a computational linguistics class, reading and conversation](frontend/public/study/web-workspace.png)](https://ragscholar.nikolaitennant.com/)

## From question to source

A question in a class opens only its assigned readings and recent conversation. A server-side OpenAI model (GPT-6.2 Sol) can search the class, open a page or read the text around a result. A question in a workspace with no readings gets a conversational study answer.

For a sourced answer the service checks that each quotation occurs in the original text, then makes a separate model call to check whether the evidence supports the paragraph and refers to the right subject. When evidence is missing, the reader can see which part the service could establish. Tap a citation to open the source. [Study evaluation](READER_EVALUATION.md)

The web and iOS clients authenticate with Firebase before calling the answer service. A Cloudflare Worker keeps the OpenAI key in a server secret and enforces five questions per account per UTC day. The shared pilot allows 35 model calls per day and 350 per month, with spending ceilings of US$1.25 per day and US$8 per month. It reserves the maximum estimated cost before each call and reconciles it against the provider’s token counts when available. A question with evidence can need two to four model calls.

Firebase Authentication provides sign-in. Firestore stores the private classes, projects, reading material and conversations used by the web and SwiftUI apps. Each account has 12 document slots. An original can be up to 4 MB, 24 PDF pages and 60,000 bytes of extracted text. Originals larger than 768 KiB are saved in parts in one database transaction and checked when reopened. The website reads text-based PDFs, Word, Markdown and text. The iOS picker accepts PDF, Markdown and text.

## Run the shared workspace

From the project root, run `npm ci --prefix frontend --legacy-peer-deps`, then `npm run dev`. Open [localhost:3000](http://localhost:3000). This preview uses the same private account and library as the published app. PDF.js is bundled automatically when the frontend starts or builds.

## Optional Python development stack

With Docker, Node 22 and uv installed, run this from the repository root:

```sh
./dev/start-local.sh --legacy-stack
```

Open [RAG Scholar on localhost](http://localhost:3000), create a demo account, add a PDF, Word, Markdown or text file, or choose the included Ingenuity flight note. Both paths use the same indexing and answer service. Click a citation to read the quotation and open the original. Text-based PDFs carry page numbers. Scans need a text layer.

The script runs Firebase Authentication, Firestore and Cloud Storage emulators under one demo project. Ollama runs Qwen3 4B Instruct for answers. The Python API runs its MiniLM encoder on the CPU. The first launch downloads the models. No cloud credentials or paid model key are needed for this setup. Use the same account in the web app and the Debug iPhone simulator to share the library and history.

To stop the API and web client, press Ctrl-C. Stop the local database with `docker compose -f compose.local.yaml stop` so Firebase can export its state to the named volume for the next launch. Run `.venv/bin/python dev/smoke.py` while the app is up to exercise the workflow with disposable local accounts. Run `.venv/bin/python dev/evaluate.py` to check cited answers, missing facts and a mistaken premise against two example documents. For the browser test, run `npx --prefix frontend playwright install chromium` and `npm --prefix frontend run test:connected`, or set `RAG_BROWSER_CHANNEL=chrome` to use an installed Chrome.

To check table reading against an independent document, download [NASA’s Ingenuity flight log](https://science.nasa.gov/wp-content/uploads/2024/06/ingenuity-helicopter-flight-log.pdf) and run `.venv/bin/python dev/evaluate.py --flight-log /path/to/flight-log.pdf`. It checks the first flight’s duration and the last flight’s date against their cited pages. For a ruled table with readable headings, the reader keeps each cell with its column name and unit. PDFs without recoverable table structure fall back to page text.

## Public reader on Firebase Spark

Install the frontend dependencies with `npm ci --prefix frontend --legacy-peer-deps`. An owner with Firebase CLI access can publish the reader and its Firestore rules with `node frontend/scripts/deploy-reader.cjs PROJECT_ID`. Enable Firebase email/password authentication and add the production hostname to the authorised domains. Deploy the answer service with `npm ci --prefix services/study-answers` and `npm run deploy --prefix services/study-answers`. Set its `OPENAI_API_KEY` through Wrangler’s secret prompt. Test the reader with `cd frontend && npx playwright test e2e/public-reader.spec.ts --workers=1`. Use `dev/check-library.sh` for the Python, TypeScript and citation contracts after installing development dependencies. Account-creating tests run only against the isolated Firebase emulators. The published site uses the live project.

Readers can delete their account and notebook in either client. An owner can finish a confirmed deletion from a previous research workspace with `python scripts/finish_reader_erasure.py FIREBASE_UID` after the token-expiry window. Use the matching project and bucket. A failed cleanup leaves the request in Firestore for a retry.

## Optional hosted Python service

This deployment option runs the local Python architecture on Cloud Run. The live study workspace above uses Firebase Spark and GPT-6.2 Sol through the shared, capped answer service.

The API verifies Firebase ID tokens against `GOOGLE_CLOUD_PROJECT` and accesses that project's Firestore and Cloud Storage with the runtime's Google credentials. Set `STORAGE_BUCKET` to the actual bucket name and supply a persistent Fernet `ENCRYPTION_KEY` through the hosting secret manager before enabling user-provided OpenAI keys. Keys are write-only in Settings. The hosted answer path uses the signed-in reader's saved provider key.

For the five-reader pilot, configure `PILOT_READER_UIDS` with a JSON array of invited Firebase Authentication UIDs. An empty list closes access to all readers. The API checks membership before accessing a library. The root rules restrict direct access to the user-owned study workspace. The Python library uses separate server-managed collections and an authenticated API for its originals. A separate server secret, `PILOT_OPENAI_KEY`, enables shared questions and summaries. Readers can upload and ask questions without supplying a personal key.

The pilot allows five shared answer attempts per reader per UTC day and 100 across the project per UTC month. Firestore reserves both allowances before each shared model call, including retries initiated by a reader. Shared answers use GPT-6 Luna with a 500-token output limit. The pilot searches by wording and by meaning. An Apache-licensed MiniLM encoder runs on the API’s CPU and is bundled at build time. Uploads and searches incur no embedding-provider fees. Older documents indexed with another model remain searchable by their text. [Encoder model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2)

As a sizing example, 100 answers with 4,000 input and 500 output tokens each would cost about US$0.07 for inference at the December 2026 standard prices. Cloud Run, Firebase, storage, builds and network traffic are billed separately. The pilot deployment specifies one CPU, 1 GiB RAM, zero minimum instances, one maximum instance and no GPU. [Model pricing](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Cloud Run pricing](https://cloud.google.com/run/pricing)

The deployment starts with `PILOT_INVITE_ONLY=true`. Until the first UID is enrolled, every sign-in is refused library access. The intended Firebase bucket is `ragscholarai.firebasestorage.app` in the same region as Firestore. Verify that it exists, or create the default Firebase Storage bucket in Belgium on launch.

Before opening the pilot, check the existing project's resources and billing account, configure a £5-equivalent project budget alert and store the pilot secret. Deploy the API, hosting and the database rules, then test one invited account and one uninvited account against the hosted service. A billing alert sends a notification. Clearing the reader list closes library access. [Firebase budget alerts](https://firebase.google.com/docs/projects/billing/budget-alerts)

## Clients

- The [web client](frontend/) is built with React and TypeScript. The hosted workspace connects directly to Firebase and the local stack uses FastAPI.
- The [native iOS client](ios-native/RAGScholar/) is built with SwiftUI. The Debug simulator connects to the live account by default. Set `RAG_USE_EMULATORS=1` to use the isolated Python stack. The app has not been released on the App Store.

[Architecture and development notes](RAG_SCHOLAR_ARCHITECTURE.md)
