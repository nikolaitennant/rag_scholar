# How well does the browser reader find evidence?

For a source-backed question, retrieval and answer selection can fail independently. This check measures both. It covers the free browser reader deployed with RAG Scholar. The local generative service and the iPhone reader use different models.

The comparison used 48 questions from 45 papers in the QASPER v0.3 test set. The same question IDs and full paper text went into both revisions. A stable hash selected 32 single-span questions with a human-annotated evidence paragraph and 16 questions all annotators marked unanswerable. Papers had to fit the app’s text limit. Each paragraph was passed as one source unit so the retrieved location could be compared with the human evidence. These location scores do not measure PDF page extraction. [QASPER paper](https://aclanthology.org/2021.naacl-main.365/)

| On this sample | Keyword retrieval at 07f1dcf | Hybrid retrieval and revised span selection |
| --- | ---: | ---: |
| Human evidence in the first four retrieved paragraphs | 12/32 | 19/32 |
| Final answer drawn from a human evidence paragraph | 6/32 | 11/32 |
| Exact answer after normalisation | 2/32 | 3/32 |
| Mean answer-token F1 on answerable questions | 0.139 | 0.186 |
| Unanswerable questions correctly declined | 10/16 | 10/16 |

The new reader returned 27 answers across the 48 questions. Six were responses to questions marked unanswerable. An exact quote is evidence that those words appear in the paper. Whether the quote answers the question requires a separate check. This small sample excludes yes/no, abstractive, multi-span, table and figure questions. It cannot establish the system’s accuracy on a course, a subject area or student traffic generally.

On the original Transformer paper, the earlier reader returned “5.2” for a hardware question. The revised reader found “NVIDIA P100 GPUs” and followed a question about the base model’s training time with the big model’s 300,000 steps (3.5 days). These are individual regression checks. [Attention Is All You Need](https://proceedings.neurips.cc/paper/7181-attention-is-all-you-need.pdf)

## Independent paper holdout, December 2026

The revised reader uses all available windows for small texts and preserves candidates from distinct documents in longer collections. It adds [deepset’s TinyRoBERTa](https://huggingface.co/deepset/tinyroberta-squad2) for reading long selections. On the original diagnostic questions, exact answers rose from 3 to 6 out of 32 and correct abstentions from 10 to 11 out of 16. Selection of the annotated paragraph fell from 11 to 9 out of 32 on that same set.

Before inspecting the next set, we froze the worker and selected a new sample by paper. These 48 papers have no overlap with the diagnostic sample. Both workers received identical questions and paper text.

| Independent QASPER questions | Previous reader | Revised reader |
| --- | ---: | ---: |
| Human evidence in first four paragraphs | 20/32 | 20/32 |
| Final answer drawn from a human evidence paragraph | 6/32 | 7/32 |
| Exact answer with human evidence | 1/32 | 3/32 |
| Mean answer-token F1 | 0.082 | 0.139 |
| Unanswerable questions correctly declined | 13/16 | 15/16 |

The independent run still missed most exact answers. Treat answers as a starting point for reading the original. These figures apply to the extractive browser reader. The separate cloud explanation model has functional checks for multi-document citations and abstention, but has no comparable accuracy estimate yet. Evidence coverage across documents matters particularly for comparisons, as shown by [Banerjee et al.](https://aclanthology.org/2026.findings-emnlp.2222/). [RESEARCHQA](https://aclanthology.org/2026.tacl-1.62/) also studies question answering and evidence in research literature.

## Reproduce

Download and unpack the [official QASPER test set](https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-test-and-evaluator-v0.3.tgz). Start the app and run the following from the frontend directory, with Chrome installed.

```sh
RAG_READER_URL=http://localhost:3000/reader node scripts/evaluate-reader.cjs /path/to/qasper-test-v0.3.json
```

The harness asks the worker actual questions, records retrieved paragraph IDs, normalises answer tokens and reports the results. To compare another revision, point the same harness at its reader.

The bounded second retrieval pass is informed by corrective retrieval research. It searches the user’s material again when the model cannot extract an answer. It never silently adds web sources to a class. A future evaluation of generated, multi-source explanations should score both the correctness and the completeness of citations at the claim level. [Corrective Retrieval Augmented Generation](https://arxiv.org/abs/2401.15884) · [ALCE citation evaluation](https://aclanthology.org/2023.emnlp-main.398/)

Set `RAG_EVAL_SPLIT=holdout` to reproduce the independent sample and `RAG_EVAL_WORKER=/path/to/passage-worker.js` to compare a frozen reader.
