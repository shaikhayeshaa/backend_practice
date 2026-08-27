import mongoose, { isValidObjectId } from "mongoose"
import { Video } from "../models/video.models.js"
import { ApiError } from "../utils/api_error.js"
import { ApiResponse } from "../utils/api_response.js"
import { asyncHandler } from "../utils/async_handler.js"
import {
    deleteFileFromCloudinary,
    uploadOnCloudinary
} from "../utils/cloudinary_service.js"


const publishAVideo = asyncHandler(async (req, res) => {
    const { title, description } = req.body

    if (!title?.trim() || !description?.trim()) {
        throw new ApiError(400, "Title and description are required")
    }

    const videoLocalPath = req.files?.videoFile?.[0]?.path
    const thumbnailLocalPath = req.files?.thumbnail?.[0]?.path

    if (!videoLocalPath) {
        throw new ApiError(400, "Video is required")
    }

    if (!thumbnailLocalPath) {
        throw new ApiError(400, "Thumbnail is required")
    }

    const uploadedVideo = await uploadOnCloudinary(videoLocalPath)
    const uploadedThumbnail = await uploadOnCloudinary(thumbnailLocalPath)

    if (!uploadedVideo) {
        throw new ApiError(500, "Video upload failed")
    }

    if (!uploadedThumbnail) {
        throw new ApiError(500, "Thumbnail upload failed")
    }

    const createdVideo = await Video.create({
        videoFile: uploadedVideo.secure_url || uploadedVideo.url,
        videoPublicId: uploadedVideo.public_id,
        thumbnail: uploadedThumbnail.secure_url || uploadedThumbnail.url,
        thumbnaiPublicId: uploadedThumbnail.public_id,
        title: title.trim(),
        description: description.trim(),
        duration: uploadedVideo.duration,
        owner: req.user._id
    })

    return res.status(201).json(
        new ApiResponse(201, "Video Uploaded Successfully", createdVideo)
    )
})

const getAllVideos = asyncHandler(async (req, res) => {

    // Query parameters ke defaults set karo
    const { page = 1, limit = 10, query, sortBy, sortType, userId } = req.query

    // values comes from api as string
    // Pagination values ko numbers mein convert karo
    const pageNumber = Number.parseInt(page, 10)
    const limitNumber = Number.parseInt(limit, 10)

    // Page aur limit ki validation
    if (!Number.isInteger(pageNumber) || pageNumber < 1) {
        throw new ApiError(400, "Page must be a positive integer")
    }

    if (!Number.isInteger(limitNumber) || limitNumber < 1 || limitNumber > 100) {
        throw new ApiError(400, "Limit must be between 1 and 100")
    }

    // Agar userId diya gaya hai to woh valid MongoDB ObjectId hona chahiye
    if (userId && !isValidObjectId(userId)) {
        throw new ApiError(400, "Invalid user id")
    }

    // Public listing mein sirf published videos return karo
    const matchStage = {
        isPublished: true
    }

    // Kisi specific user ki videos filter karo
    if (userId) {
        matchStage.owner = new mongoose.Types.ObjectId(userId)
    }

    // Search query ko regex special characters se escape karke
    // title aur description dono mein case-insensitive search karo
    // "i" means case insensitive
    if (query?.trim()) {
        const escapedQuery = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        matchStage.$or = [
            { title: { $regex: escapedQuery, $options: "i" } },
            { description: { $regex: escapedQuery, $options: "i" } }
        ]
    }

    // Sirf approved fields par sorting allow karo
    const allowedSortFields = ["createdAt", "updatedAt", "title", "views", "duration"]
    const sortField = allowedSortFields.includes(sortBy) ? sortBy : "createdAt"
    const sortDirection = sortType?.toLowerCase() === "asc" ? 1 : -1

    const videoAggregate = Video.aggregate([
        // Upar banaye gaye filters apply karo
        { $match: matchStage },

        // User collection se video owner ki details hasil karo
        {
            $lookup: {
                from: "users",
                localField: "owner",
                foreignField: "_id",
                as: "owner"
            }
        },

        // Owner array ko single object mein convert karo
        {
            $unwind: {
                path: "$owner",
                preserveNullAndEmptyArrays: true
            }
        },

        // Response mein sirf required video aur public owner fields rakho
        {
            $project: {
                videoFile: 1,
                thumbnail: 1,
                title: 1,
                description: 1,
                duration: 1,
                views: 1,
                isPublished: 1,
                createdAt: 1,
                updatedAt: 1,
                "owner._id": 1,
                "owner.username": 1,
                "owner.fullName": 1,
                "owner.avatar": 1
            }
        },

        // Requested field par sort karo; default newest videos first hain
        { $sort: { [sortField]: sortDirection, _id: -1 } }
    ])

    // Aggregation result par pagination apply karo
    const videos = await Video.aggregatePaginate(videoAggregate, {
        page: pageNumber,
        limit: limitNumber
    })

    const result = {
        pagination: {
            videoCount: videos.totalDocs,
            currentPage: videos.page,
            totalPages: videos.totalPages,
            hasNextPage: videos.hasNextPage,
            hasPreviousPage: videos.hasPrevPage
        },
        videos: videos.docs,
    }

    // Paginated videos aur pagination metadata client ko return karo
    return res.status(200).json(
        new ApiResponse(200, "Videos fetched successfully", result)
    )
})

const getVideoById = asyncHandler(async (req, res) => {
    const { videoId } = req.params


    if (videoId && !isValidObjectId(videoId)) {
        throw new ApiError(400, "Invalid video")
    }

    const selectedVideo = await Video.aggregate(
        [
            {
                $match: {
                    _id: new mongoose.Types.ObjectId(videoId)

                }
            },
            {
                $lookup: {
                    from: "users",
                    localField: "owner",
                    foreignField: "_id",
                    as: "owner"
                }
            },
            {
                $unwind: {
                    path: "$owner",
                    preserveNullAndEmptyArrays: true
                }
            },
            {
                $project: {
                    videoFile: 1,
                    thumbnail: 1,
                    title: 1,
                    description: 1,
                    duration: 1,
                    views: 1,
                    isPublished: 1,
                    createdAt: 1,
                    updatedAt: 1,
                    "owner._id": 1,
                    "owner.username": 1,
                    "owner.fullName": 1,
                    "owner.avatar": 1
                }
            },
        ]
    )
    return res.status(200).json(
        new ApiResponse(200, "Video fetched successfully", selectedVideo[0])
    )
})

const updateVideo = asyncHandler(async (req, res) => {
    const { videoId } = req.params
    const { title, description } = req.body

    if (!isValidObjectId(videoId)) {
        throw new ApiError(400, "Invalid video")
    }

    const updates = {}

    if (title !== undefined) {
        if (!title.trim()) {
            throw new ApiError(400, "Title cannot be empty")
        }
        updates.title = title.trim()
    }

    if (description !== undefined) {
        if (!description.trim()) {
            throw new ApiError(400, "Description cannot be empty")
        }
        updates.description = description.trim()
    }

    const thumbnailLocalPath = req.file?.path

    if (thumbnailLocalPath) {
        const thumbnail = await uploadOnCloudinary(thumbnailLocalPath)

        if (!thumbnail) {
            throw new ApiError(500, "Thumbnail uploading failed")
        }

        updates.thumbnail = thumbnail.secure_url || thumbnail.url
        updates.thumbnaiPublicId = thumbnail.public_id
    }

    if (Object.keys(updates).length === 0) {
        throw new ApiError(400, "Provide title, description, or thumbnail")
    }

    const video = await Video.findByIdAndUpdate(
        videoId,
        { $set: updates },
        {
            new: true,
            runValidators: true
        }
    )

    if (!video) {
        throw new ApiError(404, "Video not found")
    }

    return res
        .status(200)
        .json(
            new ApiResponse(
                200,
                "Updated Successfully",
                video
            )
        )
})

const togglePublishStatus = asyncHandler(async (req, res) => {
    const { videoId } = req.params

    if (!isValidObjectId(videoId)) {
        throw new ApiError(400, "Invalid video")
    }

    const video = await Video.findOneAndUpdate(
        {
            _id: videoId,
            owner: req.user._id
        },
        [
            {
                $set: {
                    isPublished: { $not: ["$isPublished"] }
                }
            }
        ],
        {
            new: true,
            updatePipeline: true
        }
    )

    if (!video) {
        throw new ApiError(404, "Video not found")
    }

    return res.status(200).json(
        new ApiResponse(
            200,
            video.isPublished
                ? "Video published successfully"
                : "Video unpublished successfully",
            video
        )
    )
})

const deleteVideo = asyncHandler(async (req, res) => {
    const { videoId } = req.params

    if (!isValidObjectId(videoId)) {
        throw new ApiError(400, "Invalid video")
    }

    const video = await Video.findOne({
        _id: videoId,
        owner: req.user._id
    })

    if (!video) {
        throw new ApiError(404, "Video not found")
    }

    const [deletedVideoFile, deletedThumbnail] = await Promise.all([
        deleteFileFromCloudinary(video.videoPublicId, "video"),
        deleteFileFromCloudinary(video.thumbnaiPublicId, "image")
    ])

    if (
        (video.videoPublicId && !deletedVideoFile) ||
        (video.thumbnaiPublicId && !deletedThumbnail)
    ) {
        throw new ApiError(502, "Video deletion from Cloudinary failed")
    }

    await video.deleteOne()  /// deletes from mongoDB

    return res.status(200).json(
        new ApiResponse(
            200,
            "Video deleted successfully",
            video
        )
    )
})

export {
    publishAVideo,
    getAllVideos,
    getVideoById,
    updateVideo,
    togglePublishStatus,
    deleteVideo
}
