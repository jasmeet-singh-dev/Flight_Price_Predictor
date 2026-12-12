# Flight Price Predictor

Likely fares for 983 direct routes in Europe and the United States, and what usually happens if you wait. An analysis
and a price model built on **20.4 million price checks** of 2 million flights, from May 2025 to October 2026.

**Website: https://jasmeet-singh-1801.github.io/Flight_Price_Predictor/**

![Dashboard with the likely fare of each airline, the price curve until departure, and the reasons for the price](docs/dashboard.png)

## What the data shows

| Question | Answer |
| --- | --- |
| How much dearer is the last minute? | The day before departure, a flight typically costs 1.9 times as much as a month before. Ryanair: 3 times |
| Should I wait another week? | Two weeks before departure, waiting made the fare dearer in 62% of the cases and cheaper in 13% |
| Which day should I fly? | Wednesday flights cost about 14% less than Sunday flights |
| Which day should I book? | It hardly matters: about 1% between the best and the worst weekday |
| Which month is cheapest? | February. August and May are the dearest |
| When is the price lowest? | For 58% of the flights, the lowest price was available 31 to 60 days before departure. In the last week: 7% |
| Do holidays matter? | Yes: up to two days before a national holiday, fares are about 9% higher |
| Did fares rise? | By about 4% from 2025 to 2026, for the same airline and route |

The [notebook](analysis/flight_fares.ipynb) has the code, the charts and the limits of each answer.

## The website

- **Welcome**: the question, a 3D map of Europe with planes on some of the routes, and the four main numbers.
- **Dashboard**: choose a route and a date. See each airline's likely fare and range, how the fare changes until
  departure, other weekdays and times, and what each detail adds to the price. Enter the price you see today, and it
  says how often such a fare was higher or lower a week later. Eight key numbers show, among others, until when to
  book, how stable the prices of the airline are, and the CO₂ for one passenger.
- **When to book**: how fares climb before departure, for each airline, when the lowest price appears, and the effect
  of weekday, month, time and holidays.
- **Model**: the test results of the estimates and of the advice, also by airline, and what to keep in mind.

Every page has a dark and a light theme. The estimates run in the browser, from one small file per airport.

![When to book: fares climb in the last weeks, and the effect of weekday, month and time](docs/when-to-book.png)

## The model

The model in [ml/model.py](ml/model.py) starts with the typical fare of a route and adjusts it one detail at a time:
airline, days until departure, Christmas season, national holidays, month, weekday, time. Each adjustment is the median
difference in that group, made smaller when the group has few prices. So every estimate comes with its reasons.

I compared it with four others. All learned from prices up to January 2026 and were compared on February to April. Then
all learned from prices up to April and were tested on one million prices from 28 June to 8 October 2026:

| Typical error (half of the estimates are closer) | When choosing | In the test | Average error, test |
| --- | --- | --- | --- |
| One price per airline and route | 31.5% | 30.8% | €91 |
| Same airline, route and days ahead | 25.5% | 23.5% | €77 |
| Linear (ridge) | 28.7% | 24.7% | €76 |
| Gradient boosting | 21.4% | 21.0% | €77 |
| **Fare steps (used)** | 21.4% | 20.7% | €73 |

The price range should hold the real fare 80% of the time. In the test it held 83%.

### What improved it

The first version had a typical error of 23.6% on February to April, and 21.6% in the test. Every change was chosen on
February to April only:

| Change | Typical error after it |
| --- | --- |
| Remove repeated checks on one day, go through the steps twice | 23.1% |
| Give recent prices more weight | 23.0% |
| Trust small groups more in the detailed steps | 22.1% |
| Add weekday with time, and weekday with days ahead | 21.6% |
| Add national holidays | 21.4% |

These did not help clearly and were left out: removing prices that jump for one check, leaving out small routes, aircraft
type, travel time, distance, number of airlines, school holidays in addition to national ones, and ranges that also
depend on the days ahead. The flight number helped a little, but travellers rarely know it. A larger gradient boosting
model reached 20.8% on the same months. It would need a server, and it could not explain its prices.

### Book or wait?

[ml/advice.py](ml/advice.py) compares the price a traveller sees with the usual fare, then looks up what happened to
such fares a week later. It rates the price as low, typical or high, and says "book now" when a higher fare was clearly
more common than a lower one. On 229,190 fares from the test period:

| Answer | Share of fares | Higher a week later | Lower a week later |
| --- | --- | --- | --- |
| Book now | 39% | 66% | 9% |
| All other fares | 61% | 30% | 22% |

It never recommends waiting. I tested that too: waiting when it looked better changed the price by only about 1%, and
not always for the better.

### Limits

- The prices end in October 2026. Estimates for later flights assume that fares keep their pattern.
- Prices were collected almost daily until October 2025, then less often, and on only 16 days after April 2026.
- The data has only one Christmas season, so a special year cannot be told apart from a usual one.
- The model does not know school holidays, events, or how full a flight is.
- Fares are for one adult in economy, one way, on direct flights, in euros, without bags.
- Earlier versions were tested on the same months, so the test is not fully independent.
- The published model also learned from the prices of the test, after the test was done.

## Run it

With Docker, website and API on http://localhost:8000:

```bash
docker build --tag flights .
docker run --rm --publish 127.0.0.1:8000:8000 flights
```

The API answers the same question for programs. Its documentation is at `/docs`:

```bash
curl "http://localhost:8000/api/estimate?origin=FRA&destination=LHR&departs=2027-01-20"
```

## Development

Needs Node.js 20.19 or newer and Python 3.12.

```bash
npm ci
npm run dev            # http://localhost:5173
npm run lint
npm test
npm run build          # type check, then static site in dist/

pip install -r requirements-dev.txt
ruff format --check ml server && ruff check ml server
python -m pytest ml server
python -m ml.train     # downloads 480 MB once, compares the models, writes the files below (needs 4 GB of memory)

pip install -r analysis/requirements.txt
jupyter nbconvert --to notebook --execute --inplace analysis/flight_fares.ipynb
```

```
analysis/            notebook with the questions, charts and answers
ml/                  data, analysis functions, fare model, comparison, training
public/fares/        what the model learned, one file per airport, written by ml/train.py
public/holidays.json national holidays by airport, and their effect, written by ml/train.py
server/              API
src/                 website
src/data/            findings and test results, written by ml/train.py, and the outline of Europe
scripts/europe.py    makes that outline from Natural Earth
```

On every push to `main`, GitHub Actions checks everything and publishes the website to GitHub Pages. This needs
**Settings > Pages > Source** set to **GitHub Actions** once.

## Data and licence

The prices are from [Historical Flight Prices](https://www.kaggle.com/datasets/daniilchuhai/flights-test) by Daniil
Chuhai (Apache 2.0), collected from Google Flights. They are not copied here; `ml/data.py` downloads them and checks
that the file is the expected version. `public/fares/` and `src/data/` hold results calculated from them. This project
is not connected to Google or any airline.

The map on the welcome page is made from [Natural Earth](https://www.naturalearthdata.com/) (public domain).

The code is under the [MIT licence](LICENSE).

An earlier analysis used fares on five Indian routes from 2019:
[Python_Project_DA](https://github.com/jasmeet-singh-1801/Python_Project_DA).
