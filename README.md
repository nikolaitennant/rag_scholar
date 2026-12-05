# RAG Scholar

RAG Scholar is a document question-answering app I built for students. Ask about a collection of papers, open a citation beneath the answer and read the passage it draws on. That last step matters when a plausible answer misrepresents its source.

[Project and screenshots](https://nikolaitennant.com/projects/#rag-scholar) · [Web app](https://ragscholarai.web.app/)

<a href="https://nikolaitennant.com/projects/#rag-scholar"><img src="https://nikolaitennant.com/projects/rag-scholar/ios-citation.webp" width="235" alt="The iOS app showing the source passage behind an answer"></a>

## From question to source

The Python service ingests documents, indexes passages with source and page information, and retrieves relevant material for each question. The answer pipeline builds citations from that material. A student can open the cited passage and judge how well it supports the answer. [Ingestion](src/rag_scholar/services/langchain_ingestion.py) · [Retrieval and generation](src/rag_scholar/services/langchain_pipeline.py) · [Citation handling](src/rag_scholar/services/langchain_citations.py)

## Clients

- The [web client](frontend/) is built with React and TypeScript and uses a FastAPI backend.
- The [native iOS client](ios-native/RAGScholar/) is built with SwiftUI. The Xcode project is available here, and the [sidebar development branch](https://github.com/nikolaitennant/rag_scholar/tree/feature/sidebar-navigation/ios-native/RAGScholar) contains the newer interface. I haven’t released it on the App Store.

[Architecture and development notes](RAG_SCHOLAR_ARCHITECTURE.md)
