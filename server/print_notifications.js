require("dotenv/config");
const mongoose = require("mongoose");

async function run() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("Missing MONGODB_URI environment variable.");
    process.exit(1);
  }

  try {
    await mongoose.connect(uri);
    console.log("Connected to MongoDB!");

    const NotificationSchema = new mongoose.Schema({}, { strict: false });
    const Notification = mongoose.model("Notification", NotificationSchema, "notifications");

    const notifications = await Notification.find({}).limit(50);
    console.log(`Found ${notifications.length} notifications:`);
    notifications.forEach((n) => {
      console.log(`- ID: ${n._id}, User: ${n.user}, Type: ${n.type}, Title: ${n.title}, CreatedAt: ${n.createdAt}`);
    });

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

run();
