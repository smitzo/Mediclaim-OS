# Documentation

## Where to start

- **Running the project:** [Development](development.md), then [Configuration](configuration.md).
- **Calling the API:** [API](api.md).
- **Understanding a result:** [How a claim becomes a reviewed result](understanding.md).
- **Changing the queue or storage:** [System design](system-design.md), then [Operations](operations.md).

## Where to read the code

| Question | Start here |
|---|---|
| What happens to an HTTP request? | [App setup](../app/main.py), [API routes](../app/api/routes.py), [job storage](../app/services/storage.py) |
| Which agent sees which pages? | [Graph](../app/core/graph.py), [schemas](../app/core/schemas.py), [agents](../app/agents/) |
| Why did a claim need review? | [Evidence](../app/services/evidence.py), [validation](../app/services/validation.py), [quality policy](../app/services/quality.py) |
| How are hostile PDFs handled? | [Document safety](../app/services/document_safety.py), [model client](../app/utils/llm_client.py) |
| How is a job recovered? | [Attempts](../app/services/attempts.py), [dispatcher](../app/workers/dispatcher.py) |
| Who can see what? | [Sessions and roles](../app/services/auth.py), [isolation tests](../tests/test_demo_isolation.py) |
| What does the reviewer see? | [Dashboard](../frontend/components/workspace/dashboard.tsx), [review form](../frontend/components/workspace/claim-review.tsx) |
| How are extraction regressions caught? | [Specimen evaluator](../scripts/evaluate_realistic.py), [CI checks](../.github/workflows/quality.yml) |
