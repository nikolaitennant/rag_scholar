# How RAG Scholar works

A student can ask about a reading in a browser, follow its citation to the original page and continue the same conversation on an iPhone. The React and SwiftUI clients both use Firebase for the library and one Cloudflare Worker for answers.

## The private library

Firebase Authentication handles registration, sign-in and password resets. The clients save class and project memberships, conversation turns and settings in `studyWorkspaces/{uid}`. They modify that state in Firestore transactions so two devices can add work against the latest saved version.

Imported readings live under `readerNotebooks/{uid}/sources/{slot}`. An entry holds the filename, extracted text, a persistent source ID and the original file or its part manifest. Large originals are split into chunks and saved atomically. The web app extracts PDF, DOCX, Markdown and plain text. The native picker accepts PDF, Markdown and plain text. PDF page boundaries survive extraction so that a quotation can point back to the right page. Scanned PDFs need a text layer.

Firestore rules bind both collections to the signed-in owner and enforce file and workspace limits. There are twelve reading slots per account. The current upload limits are 4 MiB per file, 24 pages per PDF and 60,000 bytes of extracted text per file. [Firestore rules](firestore.rules)

## What happens when someone asks a question

1. The client asks permission to send reading text to OpenAI for indexing and to share questions, recent conversation and retrieved passages for answers. It sends its Firebase ID token and the selected class, conversation or document ID to the Worker. Existing installations ask again when upgrading to semantic search.
2. The Worker verifies the token, checks that the conversation belongs to that class and uses the reader’s credentials to load the permitted text. A class search is limited to assigned readings. A single-document question is limited to that source. A library-wide chat can use the reader’s full library. The agent gets up to eight recent turns to interpret follow-up questions.
3. The service takes up to 145 words at a time from one page, with a 30-word overlap and a 1,500-character ceiling per excerpt. After consent it batches the passage text through OpenAI’s text-embedding-3-small at 256 dimensions. The Worker saves a versioned, signed-byte index with the source. It indexes existing readings on the first question and new uploads after consent. Renaming a file preserves its index. Deleting a file removes its vectors in the same transaction. A Firestore revision check protects a deleted or replaced slot.
4. For each query, the Worker computes exact cosine similarity across the selected passages and a separate term-frequency ranking. It combines the two lists with reciprocal-rank fusion. A question naming a file also searches within that file, and a comparison can draw from several readings. With at most twelve documents per account, an exact search fits the pilot without a separate vector database.
5. GPT-6.2 Sol can search again using different words, open a named page or read adjacent passages. Rewritten queries get fresh embeddings, with duplicate queries reused during the turn. The model has up to two rounds to gather evidence before writing. For a workspace with no readings it can answer general study questions.
6. For a document-based answer, the service matches each proposed quotation against its source passage. A separate model call checks whether the evidence answers this particular question and supports each paragraph. The service builds displayed citations from the stored document and page IDs. It can return a partly supported answer or say the evidence was insufficient.

These checks can still miss a relevant passage or accept a mistaken inference. The [evaluation](READER_EVALUATION.md) gives the examples tested and distinguishes development cases from held-back questions.

## Cost and access

The OpenAI credential stays in a Cloudflare secret. Generation uses the Responses API with `store: false`. A standard account can make ten requests, receive five generated answers and request indexing on twelve uploads per UTC day. The public pool allows 35 generation calls per day and 350 per month. One verified Firebase UID can use a separate owner allowance of 50 requests, 25 answers and 24 indexing requests per day, with up to 100 generation calls per day and 1,000 per month. Each pool allows 120 batched embedding calls per day and 1,200 per month. Both use the same Durable Object and spending ledger. With an owner configured, public calls can draw up to US$1 in total service spend per day and US$6 per month. Owner calls can draw up to the overall US$1.25 daily and US$8 monthly ceilings. The authenticated `GET /allowance` returns the caller’s personal limits and remaining counts. It consumes no model or study quota.

## Where to look in the code

| Component | Source |
| --- | --- |
| Web workspace and device sync | [React workspace](frontend/src/services/studyWorkspace.ts) |
| Native workspace and device sync | [SwiftUI workspace](ios-native/RAGScholar/RAGScholar/Services/StudyWorkspace.swift) |
| Token checks and request limits | [Worker](services/study-answers/worker.js) |
| Class scope and passage ranking | [Library](services/study-answers/library.js) |
| OpenAI embeddings and private per-reading indexes | [Embeddings](services/study-answers/embeddings.js) |
| Model calls, tools and citation verification | [Study agent](services/study-answers/agent.js) |
| Shared spending limits | [Allowance](services/study-answers/allowance.js) |

The original FastAPI service and its evaluation scripts remain in the repository for earlier experiments. Its deployment and indexing design are documented in the [historical architecture](https://github.com/nikolaitennant/rag_scholar/blob/ca59479/RAG_SCHOLAR_ARCHITECTURE.md).
