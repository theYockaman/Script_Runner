# Scripts

The scripts folder: a script whose command is a file path (`test_echo.sh`, `reports/weekly.py --full`) is found here,
and every script runs with this folder (or the file's own folder) as its working directory. Python scripts can
import modules kept here.

`[scripts] folder` in the settings (or `SCRIPT_RUNNER_SCRIPTS__FOLDER`) points elsewhere; Docker mounts
`SCRIPT_RUNNER_SCRIPTS_DIR` from the host over this folder.

## Folder contents

- `test_echo.sh` - Prints a line and exits 0.
- `test_fail.sh` - Prints a line and exits 2, to see a failed run (and the failure notification).
- `test_py.py` - Prints a line from Python.
