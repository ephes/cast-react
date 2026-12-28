// Entry of every page, and nothing but a door. Django's ManifestStaticFilesStorage adds a second
// hash to the name in the <script> tag, but not to the names inside of scripts. Code that another
// script imports from here would therefore run twice, each copy with a player state of its own.
import "../../css/cast_react/styles.css";

import "./app";
