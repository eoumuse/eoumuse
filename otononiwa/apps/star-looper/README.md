# Granular Orbit Looper

黒い星形の領域にオーディオファイルをドラッグ&ドロップして使う、ブラウザ版のグラニュラーサンプルルーパーです。

## Open

```sh
cd /Users/eou/Documents/Codex/2026-07-10/granular-orbit/outputs/granular-orbit-looper
python3 -m http.server 4188
```

Then open:

```text
http://127.0.0.1:4188
```

## Controls

- `DENSITY`: 粒子の発火量
- `GRAIN`: 粒の長さ
- `SPRAY`: 再生位置の散らばり
- `PITCH`: ピッチ
- `ORBIT`: ループ進行と星粒の回転
- `REACT`: 音量に対する星と虹色エッジの反応量
- `REC`: 鳴っているグラニュラー出力を WAV で録音。AudioContext は 48kHz を要求し、ブラウザが返した実 sampleRate で書き出します。
