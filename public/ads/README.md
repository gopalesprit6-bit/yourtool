# Run an ad from this folder (no code)

1. Click **Add file > Upload files** in this folder on GitHub.
2. Upload the advertiser's poster renamed to `poster.jpg` (or
   `poster.png`), **or** their video renamed to `video.mp4`.
   Click **Commit changes**.
3. Open `public/js/site-config.js`, find the `simple` block in the
   ads settings, and put the advertiser's website address between
   the quotes on the `link` line. Commit again.

The poster/video then shows on every page and in the installed app.
To stop the ad, delete the poster/video file from this folder.
While no poster/video file is here, the campaign configured in
`site-config.js` runs instead.
