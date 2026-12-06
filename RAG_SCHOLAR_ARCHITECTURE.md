# How RAG Scholar works

A student can ask about a reading in a browser, follow its citation to the original page and continue the same conversation on an iPhone. The React and SwiftUI clients both use Firebase for the library and one Cloudflare Worker for answers.

## The private library

Firebase Authentication handles registration, sign-in and password resets. The clients save class and project memberships, conversation turns and settings in `studyWorkspaces/{uid}`. They modify that state in Firestore transactions so two devices can add work against the latest saved version.

Imported readings live under `readerNotebooks/{uid}/sources/{slot}`. An entry holds the filename, extracted text, a persistent source ID and the original file or its part manifest. Large originals are split into chunks and saved atomically. The web app extracts PDF, DOCX, Markdown and plain text. The native picker accepts PDF, Markdown and plain text. PDF page boundaries survive extraction so that a quotation can point back to the right page. Scanned PDFs need a text layer.

Firestore rules bind both collections to the signed-in owner and enforce file and workspace limits. There are twelve reading slots per account. The current upload limits are 4 MiB per file, 24 pages per PDF and 60,000 bytes of extracted text per file. [Firestore rules](firestore.rules)

## What happens when someone asks a question

1. On first use, the client asks permission to send the question, recent conversation and relevant reading text to OpenAI. It sends a Firebase ID token, the question and the selected class, conversation or document ID to the Worker.
2. The Worker verifies the token, checks that the conversation belongs to that class and uses the reader’s credentials to load the permitted text. A class search is limited to assigned readings. A single-document question is limited to that source. A library-wide chat can use the reader’s full library. The agent gets up to eight recent turns to interpret follow-up questions.
3. The service splits text into overlapping passages that retain their document and page identifiers. It ranks initial candidates by how often the question’s terms appear and how rare they are across the readings. When the question names a file, the service uses the rest of the question to rank passages in that file. Comparisons can draw from several named readings.
4. GPT-6.2 Sol can search again using different words, open a named page or read adjacent passages. It has up to two rounds to gather evidence before writing its answer. For a workspace with no readings, the same model can answer a general study question without source citations.
5. For a document-based answer, the service matches each proposed quotation against its source passage. A separate model call checks whether the evidence answers this particular question and supports each paragraph. The service builds the displayed citations from the stored document and page IDs. It can return a partially supported answer or say the evidence was insufficient.

These checks can still miss a relevant passage or accept a mistaken inference. The [evaluation](READER_EVALUATION.md) gives the examples tested and distinguishes development cases from held-back questions.

## Cost and access

The OpenAI credential stays in a Cloudflare secret. Model calls use the Responses API with `store: false`. A Durable Object tracks per-account questions and shared model spend across both clients. It reserves funds before a call and reconciles the reservation with reported token usage. The pilot allows five questions per account per UTC day, 35 shared model calls per day and 350 per month. Its shared OpenAI ceilings are US$1.25 per day and US$8 per month. The library and existing answers stay available when the allowance is exhausted.

## Where to look in the code

| Component | Source |
| --- | --- |
| Web workspace and device sync | [React workspace](frontend/src/services/studyWorkspace.ts) |
| Native workspace and device sync | [SwiftUI workspace](ios-native/RAGScholar/RAGScholar/Services/StudyWorkspace.swift) |
| Token checks and request limits | [Worker](services/study-answers/worker.js) |
| Class scope and passage ranking | [Library](services/study-answers/library.js) |
| Model calls, tools and citation verification | [Study agent](services/study-answers/agent.js) |
| Shared spending limits | [Allowance](services/study-answers/allowance.js) |

The original FastAPI service and its evaluation scripts remain in the repository for earlier experiments. Its deployment and indexing design are documented in the [historical architecture](https://github.com/nikolaitennant/rag_scholar/blob/ca59479/RAG_SCHOLAR_ARCHITECTURE.md).
