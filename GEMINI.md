# TRINITY FORTUNE（トリニティ・フォーチュン） プロジェクト運用ルール

対象リポジトリ: `Ryuta-Nakamura3096/fortune_slot`
公開 URL: `https://rum-nakamura.pages.dev/slot/`
アップストリーム URL: `https://fortune-slot.ryukfunly4097.workers.dev`

## 1. バージョン更新ルール（`ver X.Y.Z`）

- **`minor-update` ブランチでの更新**: 3番目（patch）を `+1` します（例: `1.0.0` → `1.0.1`）。
- **`minor-update` 以外のブランチでの更新**: 2番目（minor）を `+1` します（例: `1.0.0` → `1.1.0`）。
- **1番目（major）**: ユーザーから明示的な指示があった場合のみ変更します。
- バージョン変更時は、画面上のバージョン表示と JS 内のバージョン定数を必ず同期します。
- `GEMINI.md` などゲーム挙動に影響しないルール・設定のみのコミットは、明示的な指示がない限りバージョン更新および GitHub Release 作成の対象外とします。

## 2. サブパス公開ルール

- `https://rum-nakamura.pages.dev/slot/` のリバースプロキシ配下で動作するため、アセット・API 参照は必ず相対パス（`./...`）を使用します。

## 3. マージ・デプロイ手順

- 作業ブランチで変更・検証完了後、自動的に `main` へ `--no-ff` でマージし、`origin main` へ push して Cloudflare の自動デプロイを実行します。
- push 後、作業ブランチも `main` に fast-forward で同期します。
- デプロイ後は本番 URL の反映を確認します。

## 4. GitHub Releases 自動作成ルール

- コード更新を `main` へ反映した際は、裸の Git タグのみではなく、必ず GitHub の **Releases** を作成します。
- GitHub CLI は `/Users/ryuta/.gemini/config/plugins/github/skills/github/scripts/gh` を使用し、`git` と同一コマンド行で連結しません。
- タグ名・リリース名は **`vX.Y.Z` 形式**、対象コミットは `main` のマージコミット、`--latest` を付与します。
- リリースノートは日本語の **「です。ます。」調** で簡潔にまとめます。
- 作成後、別コマンドで `git fetch --tags` を実行してローカルタグを同期します。
