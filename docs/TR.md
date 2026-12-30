# google-seo-mcp — Türkçe Hızlı Başlangıç

**Google Search Console, GA4, PageSpeed Insights (CrUX), IndexNow ve otomatik SEO analiz akışlarını tek bir MCP sunucusunda birleştiren çoklu-müşteri destekli açık kaynak araç.**

## Öne Çıkan Özellikler

- **Tek Sunucuda 4 Servis:** GSC + GA4 + PageSpeed Insights + IndexNow.
- **Ajanslar İçin Çoklu-Profil İzolasyonu:** Birden fazla müşteri sitesini tek JSON dosyasında izole yönetin; her profil kendi Service Account anahtarını kullanır.
- **Akıllı SEO Tool'ları:**
  - `seo_find_quick_wins`: 4–15. sıradaki ve düşük CTR'lı fırsat kelimelerini tahmini tıklama kazancına göre sıralar.
  - `seo_detect_drops`: Son 28 günü önceki 28 günle kıyaslayıp en çok trafik kaybeden sayfa/sorguları yakalar.
  - `seo_url_health`: Tek URL için GSC indeks durumu + 28 günlük trafik + PageSpeed CWV kontrolünü tek çağrıda yapar.
- **Varsayılan Salt-Okunur (Read-Only) Güvenlik:** Sitemap gönderimi ve IndexNow ancak `--allow-writes` bayrağıyla açılır.

## Hızlı Kurulum

```bash
npx -y @lemisx/google-seo-mcp init
npx -y @lemisx/google-seo-mcp doctor
```

Oluşan `google-seo-mcp.json` dosyasını Claude Desktop, Cursor, VS Code veya Antigravity MCP ayarlarınıza ekleyin:

```json
{
  "mcpServers": {
    "google-seo-mcp": {
      "command": "npx",
      "args": ["-y", "@lemisx/google-seo-mcp", "--config", "/tam/yol/google-seo-mcp.json"]
    }
  }
}
```

## Google Cloud İzinleri

1. Google Cloud projenizde **Google Search Console API** ve **Google Analytics Data API** servislerini etkinleştirin.
2. Bir **Service Account** oluşturup JSON anahtarını indirin.
3. Service Account e-postasını:
   - Search Console'da **Kısıtlı (Restricted)** veya **Tam (Full)** kullanıcı olarak,
   - GA4'te **Görüntüleyen (Viewer)** rolüyle ekleyin.
4. `npx -y @lemisx/google-seo-mcp doctor` komutuyla bağlantıları doğrulayın.
