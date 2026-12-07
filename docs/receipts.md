# Receipt intake and backup

Open **Receipts**, choose a PDF, PNG or JPEG, then select **Add original**. The self-hosted instance saves the bytes under their SHA-256 digest. Uploading the same bytes again opens the original receipt and preserves the corrections. A different scan remains a separate record. The review screen flags originals that share an amount, currency and either a nearby date or matching merchant.

## Local extraction and review

The image packages Poppler and Tesseract with English and German data. No model or receipt travels to a recognition service. Native installations can supply the same executables on PATH. The app reads up to three PDF text pages. For a PDF without readable text it scans the first page. It accepts PNG and JPEG images up to 20 megapixels. Each upload is limited to 8 MiB. One extraction runs per instance at a time, with a 15-second deadline per command. Linux also limits CPU, address space and output files for each child.

Inspect **Extracted evidence** or **Download original**. Correct the merchant, civil date, positive amount, currency, purchase/refund kind and category. Unrecognized or conflicting fields can stay blank. The amount supports hundredths of the document currency. Use the original for higher precision. A saved merchant rule matches the normalized full merchant name; choose **Use suggested category** to apply it.

Choose a confirmed EUR purchase or refund from the suggestions or search by label, date, category or account. Evidence includes source, date and amount. A split statement booking appears at its whole booked amount. Confirm an amount difference explicitly. To keep evidence for a foreign-currency purchase, an unresolved booking, or a payment that has yet to reach the statement, leave the receipt unmatched. Saving a receipt only changes its review record and optional merchant rule. Financial entries and monthly totals are independent. If the underlying payment changes, reopen the receipt to inspect the saved link and choose its current entry or remove the link.

## Complete backup and restore

Admin export contains receipt metadata, rules and payment references in the YAML database. The original bytes live in the sibling `receipt-originals/` directory on the same persistent volume. For a complete backup of the default bind-mounted installation, stop the app, archive the whole data directory in a private location and restart it.

```sh
docker stop wealthtrack
umask 077
tar -C ./data -czf ./wealthtrack-full-backup.tar.gz .
docker start wealthtrack
```

Choose a new archive filename for each backup. To restore, stop the app and unpack into a new empty directory owned by the instance operator. Mount that directory as `/data` when starting the restored instance. Keep the prior directory until totals and original downloads have been checked. If using a named volume, take a complete stopped-volume backup with the same contents. For custom paths, include the database, its sibling receipt-originals directory, data points and logs. A missing or damaged original returns an unavailable notice. Uploading the exact original bytes repairs its stored copy and preserves corrections.
