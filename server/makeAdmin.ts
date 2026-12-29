import "dotenv/config";
import mongoose from "mongoose";
import { User } from "./src/models/User";

const emailToPromote = process.argv[2]?.trim().toLowerCase();

if (!emailToPromote) {
  console.log("Please provide an email. Example: npx ts-node makeAdmin.ts user@example.com");
  process.exit(1);
}

const promoteUser = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("Missing MONGODB_URI environment variable.");
    process.exit(1);
  }

  try {
    await mongoose.connect(uri);
    console.log("Connected to DB...");

    const user = await User.findOneAndUpdate(
      { email: emailToPromote },
      { role: "admin" },
      { new: true }
    );

    if (user) {
      console.log(`Success: ${user.name} (${user.email}) is now an Admin.`);
    } else {
      console.log(`User not found with email: ${emailToPromote}`);
    }

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error("Error connecting to DB:", error);
    process.exit(1);
  }
};

promoteUser();
