# Source from the project root when running the API and web app on the host.
export GOOGLE_CLOUD_PROJECT=demo-rag-scholar GCLOUD_PROJECT=demo-rag-scholar
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19099 FIRESTORE_EMULATOR_HOST=127.0.0.1:18080
export STORAGE_EMULATOR_HOST=http://127.0.0.1:19199 STORAGE_BUCKET=demo-rag-scholar.appspot.com
export LOCAL_MODEL_URL=http://127.0.0.1:11436/v1 CHAT_MODEL=rag-scholar-local
export EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2@1110a243
export RAG_ENCODER_DIR="$PWD/.cache/rag-scholar/minilm"
export REACT_APP_USE_EMULATORS=true REACT_APP_API_URL=http://127.0.0.1:8000/api/v1
export HOST=127.0.0.1 PORT=3001 BROWSER=none PYTHONPATH=src
