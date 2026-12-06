"""Encryption utilities for sensitive data like API keys."""

import base64
import os

from cryptography.fernet import Fernet


class APIKeyEncryption:
    """Encrypt and decrypt API keys using Fernet (symmetric encryption)."""

    def __init__(self, encryption_key: str | None = None):
        """Initialize with encryption key from environment or provided key."""
        key = encryption_key or os.getenv("ENCRYPTION_KEY")
        if not key:
            raise ValueError(
                "A persistent ENCRYPTION_KEY is required to store a provider key"
            )
        self.cipher = Fernet(key.encode())

    def encrypt(self, plaintext: str) -> str:
        """Encrypt a plaintext string and return base64 encoded result."""
        if not plaintext:
            return ""

        encrypted = self.cipher.encrypt(plaintext.encode())
        return base64.b64encode(encrypted).decode()

    def decrypt(self, encrypted_text: str) -> str:
        """Decrypt a base64 encoded encrypted string."""
        if not encrypted_text:
            return ""

        return self.cipher.decrypt(
            base64.b64decode(encrypted_text, validate=True)
        ).decode()
