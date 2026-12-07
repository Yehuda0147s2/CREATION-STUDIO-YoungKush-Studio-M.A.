# Model Weights & Asset License Separation

Source code license (Apache-2.0) applies only to CREATION STUDIO application code. Downloaded AI model architectures and weights carry their own licenses and hardware requirements:

| Model / Pack | Provider | Weights License | Min RAM / VRAM |
|---|---|---|---|
| whisper.cpp `ggml-base.en.bin` | OpenAI Whisper weights / ggerganov | MIT | 2 GB RAM |
| Piper `en_US-lessac-medium` | Rhasspy / Piper | MIT | 1 GB RAM |
| Stable Diffusion XL Base 1.0 | Stability AI | CreativeML Open RAIL++-M | 12 GB RAM / 8+ GB VRAM |
| Argos Translate `en->he` | Argos Open Tech | MIT / CC0 | 2 GB RAM |

No large model weights are downloaded automatically without explicit user confirmation.
