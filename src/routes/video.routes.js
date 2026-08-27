import { Router } from 'express';
import {
    publishAVideo,
    getAllVideos,
    getVideoById,
    updateVideo,
    togglePublishStatus,
    deleteVideo
} from "../controllers/video.controller.js"
import {verifyJwt} from "../middlewares/auth.middleware.js"
import {upload} from "../middlewares/multer.middleware.js"

const router = Router();
router.use(verifyJwt); // Apply verifyJWT middleware to all routes in this file

router
    .route("/")
    .get(getAllVideos)
    .post(
        upload.fields([
            {
                name: "videoFile",
                maxCount: 1,
            },
            {
                name: "thumbnail",
                maxCount: 1,
            },
            
        ]),
        publishAVideo
    );

router
    .route("/videoID=:videoId")
    .get(getVideoById)
    .patch(upload.single("thumbnail"), updateVideo)
    .delete(deleteVideo);

router
    .route("/toggle/publish/videoID=:videoId")
    .patch(togglePublishStatus)

export default router
