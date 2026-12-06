"""Reports which torch device (MPS or CPU) models should run on."""

import torch


def best_device() -> str:
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


if __name__ == "__main__":
    device = best_device()
    print(f"torch {torch.__version__}, MPS available: {torch.backends.mps.is_available()}")
    print(f"selected device: {device}")
