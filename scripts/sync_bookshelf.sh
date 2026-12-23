#!/bin/bash

# exit when any command fails
set -e;

echo "Create venv-bookshelf-syncer"
uv venv --managed-python --python 3.11 --clear ./venvs/venv-bookshelf-syncer;

echo "Activate venv-bookshelf-syncer"
source ./venvs/venv-bookshelf-syncer/bin/activate;

echo "Install from src/bookshelf/syncer_v2/requirements.txt"
uv pip install -r src/bookshelf/syncer_v2/requirements.txt;

echo "Running 00_goodreads_scraper.py"
python3 src/bookshelf/syncer_v2/00_goodreads_scraper.py --working-directory ./src/bookshelf/syncer_v2;

echo "Running 02_all_books_flattener.py"
python3 src/bookshelf/syncer_v2/02_all_books_flattener.py --working-directory ./src/bookshelf/syncer_v2;

echo "Running 04_download_missing_thumbnails.py"
python3 src/bookshelf/syncer_v2/04_download_missing_thumbnails.py;

echo "Running 03_show_missing_thumbnails.py"
python3 src/bookshelf/syncer_v2/03_show_missing_thumbnails.py --working-directory ./src/bookshelf/syncer_v2;


echo "Deactivate venv"
deactivate;