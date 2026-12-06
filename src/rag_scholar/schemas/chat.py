from pydantic import BaseModel, Field, field_validator


class ChatCitation(BaseModel):
    """One passage explicitly referenced in the answer."""

    id: str = Field(coerce_numbers_to_str=True)
    source: str
    document_id: str | None = None
    preview: str
    page: int | None = None
    page_label: str | None = Field(default=None, coerce_numbers_to_str=True)
    line: int | None = None
    summary: str = ""
    document_type: str | None = None
    relevance_score: float | None = None

    @field_validator("page", mode="before")
    @classmethod
    def numeric_page(cls, value: int | str | None) -> int | None:
        # The native client uses an integer page. Keep printed labels separately.
        if isinstance(value, str) and not value.isdecimal():
            return None
        return int(value) if value is not None else None


class ChatResponse(BaseModel):
    response: str
    session_id: str
    sources: list[str]
    citations: list[ChatCitation] = Field(default_factory=list)
    chat_name: str | None = None
