-- CreateTable
CREATE TABLE "TripPoll" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dates" TEXT[],
    "fixed" INTEGER NOT NULL,
    "individual" INTEGER NOT NULL,
    "ceiling" INTEGER NOT NULL,
    "target" INTEGER NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TripPoll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripPollVote" (
    "pollId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "choice" TEXT NOT NULL,
    "dates" TEXT[],
    "budget" INTEGER NOT NULL,
    "reminderUser" TEXT,

    CONSTRAINT "TripPollVote_pkey" PRIMARY KEY ("pollId","key")
);

-- CreateIndex
CREATE INDEX "TripPoll_deadline_idx" ON "TripPoll"("deadline");

-- CreateIndex
CREATE INDEX "TripPollVote_reminderUser_idx" ON "TripPollVote"("reminderUser");

-- CreateIndex
CREATE UNIQUE INDEX "TripPollVote_pollId_name_key" ON "TripPollVote"("pollId", "name");

-- AddForeignKey
ALTER TABLE "TripPollVote" ADD CONSTRAINT "TripPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "TripPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
