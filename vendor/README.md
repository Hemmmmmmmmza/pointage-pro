# Bundled export dependencies

These browser libraries are included locally so image and PDF export can work after the application has been prepared for offline use. Upstream license notices are retained alongside the bundles.

| File | Version | Source | SHA-256 |
| --- | --- | --- | --- |
| html2canvas.min.js | 1.4.1 | https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js | e87e550794322e574a1fda0c1549a3c70dae5a93d9113417a429016838eab8cb |
| html2pdf.bundle.min.js | 0.10.1 | https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js | 85e6ee9ce246e3ae4424313f7e46a5ed860a28d757811de8dc9c43f306049d65 |

html2canvas: https://github.com/niklasvh/html2canvas/tree/v1.4.1

html2pdf.js: https://github.com/eKoopmans/html2pdf.js/tree/v0.10.1

The existing PDF export library version is retained to limit changes to report rendering. Dependencies are not fetched from a CDN at runtime. Review upstream changes and test actual exports before updating either bundle.
