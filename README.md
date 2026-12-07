# RAG Scholar

I built RAG Scholar, a retrieval-augmented generation (RAG) app for students. Add lecture notes, handouts or assigned readings to a class, ask a question in your own words, and open the passage behind the answer. I designed the retrieval system to combine keyword and vector search across each class’s documents and check the evidence behind each cited explanation. The live web app can keep the original PDF beside the chat. The native iPhone and iPad app is in a private TestFlight beta. Both share each student’s classes, files and chat history through Firebase.

[Open the study workspace](https://ragscholar.nikolaitennant.com/) · [Try the document reader without an account](https://ragscholar.nikolaitennant.com/reader) · [Watch the iPhone walkthrough](https://ragscholar.nikolaitennant.com/study/ios-study-demo.mp4)

[![The web workspace with a probability class, two MIT readings and a saved chat about expected value](frontend/public/study/web-workspace.png)](https://ragscholar.nikolaitennant.com/)

## From question to source

A question in a class opens only its assigned readings and recent conversation. Once the reader opts in, OpenAI embeds the passages in each reading. The service saves those vectors with the private file, then combines semantic similarity with keyword ranking for each question. A server-side model (GPT-6.2 Sol) can rephrase a search, open a page or read the text around a result. If the shared generation allowance runs out, the reader can still open matching passages. When the embedding allowance is also exhausted, the service can find exact terms without another provider call. A workspace with no readings supports general study questions.

For a sourced answer the service checks that each quotation occurs in the original text, then makes a separate model call to check whether the evidence supports the paragraph and refers to the right subject. When evidence is missing, the reader can see which part the service could establish. Tap a citation to open the source. [Study evaluation](READER_EVALUATION.md)

The web and iOS clients authenticate with Firebase before calling the answer service. A standard account can make ten study requests and receive up to five answers per UTC day. A passage-only search preserves the remaining answers. A Cloudflare Worker keeps the OpenAI key in a server secret and checks the account’s allowance on each request. It also limits bursts to about 30 signed-in study, indexing or allowance requests per account per minute at each Cloudflare location. Readers can see their remaining answers in the app.

The pilot caps combined generation and embedding spend at US$1.25 per day and US$8 per month. When one verified account is configured as the owner, it can make 50 requests and receive up to 25 answers per day. Its provider calls are counted separately. Only that account can draw on the final US$0.25 of the daily budget or US$2 of the monthly budget. The service reserves funds before each call and reconciles them against reported token usage.

Firebase Authentication provides sign-in. Firestore stores private classes, projects, readings and conversations for both apps. Each account has 12 reading slots. A PDF can be up to 4 MB. Pick up to 24 consecutive pages and 60,000 bytes of searchable text per reading. Citations use the original PDF page numbers, and the full original remains available, including scanned pages. The web app also accepts Word, Markdown and text. The iOS picker accepts PDF, Markdown and text.

Each new question and answer is saved as its own Firestore record. Both apps load 20 turns at a time and can reopen conversations saved by earlier versions. Reconnecting after a dropped acknowledgement recovers the same saved answer. On desktop, a citation can stay open beside the conversation while the student asks a follow-up.

The Rewards Store uses study points. The first chat earns 10, the first reading earns 15 and the first class or project earns 20. A theme unlocked on the web is available on the same account on iPhone. Switching between owned themes is free.

## Run the shared workspace

Use Node.js 22.12+ on the 22.x line, or Node.js 24 LTS. Install the web dependencies with `npm ci --prefix frontend` and run `npm run dev` in the repository root. Open [localhost:3000](http://localhost:3000). Sign in with the same account as the published app. Both use the hosted study agent.

To run the iPhone or iPad app from source, open `ios-native/RAGScholar/RAGScholar.xcodeproj` in Xcode and run the `RAGScholar` scheme. The native client opens cited PDFs with PDFKit. [iOS setup](ios-native/RAGScholar/README.md)

## Deployment and checks

Firebase Hosting serves the web app. Enable email/password authentication and add the site's hostname to the project's authorised domains. With the Firebase CLI signed in, run `node frontend/scripts/deploy-reader.cjs PROJECT_ID` to deploy the app and Firestore rules.

The answer service runs on Cloudflare Workers. Install its dependencies with `npm ci --prefix services/study-answers`. From `services/study-answers`, set `OPENAI_API_KEY` with `npx wrangler secret put OPENAI_API_KEY`, run `npm test` with Node 24, then `npm run deploy`. To reserve usage for the operator, set `STUDY_OWNER_UID` to that account’s Firebase UID using a Worker secret. The Worker checks the signed token’s UID and email verification status. Without this binding, the whole budget serves the standard pilot.

Run `dev/check-library.sh` with the development dependencies installed for the Python, TypeScript, web and study-agent checks. For the browser suite, point `RAG_WORKSPACE_URL` at an emulator-backed web app and run `npm --prefix frontend run test:connected`. These tests use real Firebase emulators and fixed model replies to check consent, persistence and opening a cited original. The [evaluation notes](READER_EVALUATION.md) record the questions tested against the live OpenAI service, the evidence used to judge the answers and the failures that led to changes.

Readers can delete their account and library from either client. To finish a previously confirmed deletion for the earlier Python workspace, an administrator can use `scripts/finish_reader_erasure.py` after the token-expiry window.

[Architecture and source guide](RAG_SCHOLAR_ARCHITECTURE.md) · [Earlier Python stack and reproduction instructions](https://github.com/nikolaitennant/rag_scholar/blob/ca59479/README.md)
